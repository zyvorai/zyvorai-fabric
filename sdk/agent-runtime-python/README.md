# Sentra Agent Runtime Python client

Use Python 3.10+ to operate already deployed agents. The client uses only the
standard library. Agent code still runs in the configured guest runtime.

From the repository root run `python -m pip install ./sdk/agent-runtime-python`.
Set FABRIC_AGENT_URL to the runtime endpoint (use HTTPS for remote hosts)
and FABRIC_AGENT_TOKEN to a scoped bearer token.

```python
import os
from uuid import uuid4
from sentra_agent import Client

client = Client(os.environ["FABRIC_AGENT_URL"], token=os.environ["FABRIC_AGENT_TOKEN"])
task_id = str(uuid4())  # Persist this ID and reuse it if the request times out.
session = client.create_session("echo-agent", {"text": "hello"}, request_id=task_id)
print(client.get_session(session["id"])["status"])
```

Use `list_agents()` and `list_sessions()` for discovery. Session operations
`steer(id, message)`, `hibernate(id)`, `resume(id)`, `cancel(id)` and
`delete_session(id)` return the decoded response or None for an empty body.
HTTP failures raise `RuntimeAPIError` with a numeric `status`. Transport errors
propagate directly. The client does not automatically retry requests.

Run `python -m unittest discover -s sdk/agent-runtime-python` from the repo root.
