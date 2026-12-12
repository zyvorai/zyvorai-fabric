// Copyright 2026 Zyvor AI Labs · https://zyvor.dev
// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

//! Refuse YAML that grows far beyond its own size while it is parsed.
//!
//! A byte cap on the document is not enough. `serde_yaml` gives every `*alias` a full copy of the anchored node, and
//! its repetition limit counts the aliases followed, not how much each one copies, so one large anchor referenced
//! many times expands quadratically. A `%TAG` directive does the same earlier, in the loader, which repeats the tag
//! prefix on every node that uses it. Separately, the scanner's time grows with the number of `{` times the length of
//! the document, long before the nesting limit is applied. [`check`] refuses such text, then walks the document with
//! a budget before anything is built from it.

use serde::de::{
    DeserializeSeed, Deserializer, EnumAccess, Error, MapAccess, SeqAccess, VariantAccess, Visitor,
};
use std::fmt;

/// Most `{` a document may contain, wherever they are. At this many, scanning 256 KiB takes seconds; unbounded, it
/// takes half a minute.
pub const MAX_OPEN_BRACES: usize = 10_000;

/// Whether a `%TAG` directive appears where the YAML scanner would honour one: at the start of a line.
fn has_tag_directive(text: &str) -> bool {
    text.split(['\n', '\r', '\u{85}', '\u{2028}', '\u{2029}'])
        .any(|line| line.trim_start_matches('\u{feff}').starts_with("%TAG"))
}

/// What is left of the allowance for one document.
struct Budget {
    values: usize,
    text_bytes: usize,
    exhausted: bool,
}

impl Budget {
    fn charge<E: Error>(&mut self, text_bytes: usize) -> Result<(), E> {
        match (
            self.values.checked_sub(1),
            self.text_bytes.checked_sub(text_bytes),
        ) {
            (Some(values), Some(text)) => {
                self.values = values;
                self.text_bytes = text;
                Ok(())
            }
            _ => {
                self.exhausted = true;
                Err(E::custom("the document expands too far"))
            }
        }
    }
}

/// Visits every value of a document, aliases expanded, keeping nothing.
struct Walk<'a>(&'a mut Budget);

impl<'de> DeserializeSeed<'de> for Walk<'_> {
    type Value = ();

    fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_any(self)
    }
}

impl<'de> Visitor<'de> for Walk<'_> {
    type Value = ();

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a YAML value")
    }

    fn visit_bool<E: Error>(self, _: bool) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_i64<E: Error>(self, _: i64) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_i128<E: Error>(self, _: i128) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_u64<E: Error>(self, _: u64) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_u128<E: Error>(self, _: u128) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_f64<E: Error>(self, _: f64) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_str<E: Error>(self, v: &str) -> Result<(), E> {
        self.0.charge(v.len())
    }

    fn visit_bytes<E: Error>(self, v: &[u8]) -> Result<(), E> {
        self.0.charge(v.len())
    }

    fn visit_unit<E: Error>(self) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_none<E: Error>(self) -> Result<(), E> {
        self.0.charge(0)
    }

    fn visit_some<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_any(self)
    }

    fn visit_newtype_struct<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
        deserializer.deserialize_any(self)
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
        self.0.charge(0)?;
        while seq.next_element_seed(Walk(&mut *self.0))?.is_some() {}
        Ok(())
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
        self.0.charge(0)?;
        while map.next_key_seed(Walk(&mut *self.0))?.is_some() {
            map.next_value_seed(Walk(&mut *self.0))?;
        }
        Ok(())
    }

    /// A node with a custom tag (`!name value`).
    fn visit_enum<A: EnumAccess<'de>>(self, data: A) -> Result<(), A::Error> {
        let ((), value) = data.variant_seed(Walk(&mut *self.0))?;
        value.newtype_variant_seed(Walk(self.0))
    }
}

/// Why a document was not accepted.
#[derive(Debug)]
pub enum Refused {
    /// Bigger than allowed, as written or once expanded.
    TooLarge(String),
    /// Not YAML the parser accepts.
    Invalid(serde_yaml::Error),
}

impl fmt::Display for Refused {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::TooLarge(message) => f.write_str(message),
            Self::Invalid(error) => error.fmt(f),
        }
    }
}

impl std::error::Error for Refused {}

/// Accept `text` only if it is at most `max_bytes` long, has at most [`MAX_OPEN_BRACES`] `{`, declares no tag
/// prefixes, and expands to no more values than `max_bytes` and no more scalar text than twice that.
pub fn check(text: &str, max_bytes: usize) -> Result<(), Refused> {
    if text.len() > max_bytes {
        return Err(Refused::TooLarge(format!(
            "the document exceeds {max_bytes} bytes"
        )));
    }
    if text.bytes().filter(|b| *b == b'{').count() > MAX_OPEN_BRACES {
        return Err(Refused::TooLarge(format!(
            "the document has more than {MAX_OPEN_BRACES} `{{` characters"
        )));
    }
    if has_tag_directive(text) {
        return Err(Refused::TooLarge("%TAG directives are not accepted".into()));
    }
    let mut budget = Budget {
        values: max_bytes,
        text_bytes: max_bytes.saturating_mul(2),
        exhausted: false,
    };
    Walk(&mut budget)
        .deserialize(serde_yaml::Deserializer::from_str(text))
        .map_err(|error| {
            // serde_yaml gives up on its own ("repetition limit exceeded") when aliases are nested: that too
            // is expansion, not text that is merely not YAML.
            if budget.exhausted || error.to_string().contains("repetition limit exceeded") {
                Refused::TooLarge(format!(
                    "the document expands beyond the limit for {max_bytes} bytes (too many aliases)"
                ))
            } else {
                Refused::Invalid(error)
            }
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    const CAP: usize = 256 * 1024;

    fn too_large(text: &str) -> bool {
        matches!(check(text, CAP), Err(Refused::TooLarge(_)))
    }

    /// One anchored list referenced thousands of times: within the byte cap, under the parser's repetition limit,
    /// and more than a billion values once expanded.
    fn wide_alias_bomb() -> String {
        let mut doc = String::from("a: &a [");
        while doc.len() < CAP / 2 {
            doc.push_str("x,");
        }
        doc.push_str("x]\nb: [");
        while doc.len() < CAP - 8 {
            doc.push_str("*a,");
        }
        doc.push_str("*a]\n");
        doc
    }

    #[test]
    fn refuses_a_wide_alias_expansion() {
        let doc = wide_alias_bomb();
        assert!(doc.len() <= CAP);
        assert!(too_large(&doc));
    }

    #[test]
    fn refuses_one_long_string_repeated_by_alias() {
        let doc = format!(
            "a: &a {}\nb: [{}x]\n",
            "s".repeat(CAP / 2),
            "*a,".repeat(1000)
        );
        assert!(too_large(&doc));
    }

    #[test]
    fn refuses_nested_aliases() {
        let mut doc = String::from("a0: &a0 [x,x,x,x,x,x,x,x,x,x]\n");
        for n in 1..10 {
            let prior = format!("*a{}", n - 1);
            doc.push_str(&format!(
                "a{n}: &a{n} [{}]\n",
                [prior.as_str(); 10].join(",")
            ));
        }
        assert!(too_large(&doc));
    }

    #[test]
    fn refuses_tag_directives_however_the_line_starts() {
        for lead in ["", "# c\n", "# c\r", "\u{feff}", "# c\u{2028}"] {
            let doc = format!("{lead}%TAG !e! tag:example.com,2026:\n---\n- !e!a x\n");
            assert!(too_large(&doc), "{lead:?}");
        }
        assert!(check("note: 100%TAG\n", CAP).is_ok());
    }

    #[test]
    fn accepts_ordinary_documents() {
        for doc in [
            "",
            "# only a comment\n",
            "a: &x [1, -2, 3.5, true, null, text]\nb: *x\nc: *x\n",
            "- !Custom {k: v}\n- !Other [1]\n- !Third scalar\n",
            "defaults: &d {retries: 3}\njob:\n  <<: *d\n",
            "big: 340282366920938463463374607431768211455\nneg: -170141183460469231731687303715884105728\n",
        ] {
            assert!(check(doc, CAP).is_ok(), "{doc:?}: {:?}", check(doc, CAP));
        }
    }

    #[test]
    fn refuses_more_braces_than_the_scanner_can_take_quickly() {
        assert!(too_large(&"{a: ".repeat(MAX_OPEN_BRACES + 1)));
        let shell = "run: |\n".to_string() + &"  echo ${HOME}\n".repeat(MAX_OPEN_BRACES);
        assert!(check(&shell, CAP).is_ok());
    }

    /// Without aliases nothing can hit the budget, even a document made of as many values as will fit.
    #[test]
    fn accepts_the_densest_document_without_aliases() {
        let mut flow = String::from("[");
        while flow.len() < CAP - 4 {
            flow.push_str("1,");
        }
        flow.push_str("1]");
        assert!(check(&flow, CAP).is_ok());
        let block = "-\n".repeat(CAP / 2);
        assert!(check(&block, CAP).is_ok());
    }

    #[test]
    fn tells_oversized_from_invalid() {
        assert!(too_large(&"a".repeat(CAP + 1)));
        assert!(matches!(check("a: [", CAP), Err(Refused::Invalid(_))));
        assert!(matches!(
            check("a: *nowhere", CAP),
            Err(Refused::Invalid(_))
        ));
    }
}
