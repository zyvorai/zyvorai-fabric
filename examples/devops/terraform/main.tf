terraform {
  required_providers {
    sentrad = {
      source  = "zyvorai/sentrad"
      version = "~> 0.1"
    }
  }
}

variable "endpoint" {
  type    = string
  default = "http://127.0.0.1:9095"
}

variable "token" {
  type      = string
  sensitive = true
  default   = ""
}

variable "image" {
  type    = string
  default = "/var/lib/sentrad/images/ubuntu-22.04.qcow2"
}

provider "sentrad" {
  endpoint = var.endpoint
  token    = var.token
}

resource "sentrad_vm" "web" {
  name   = "web-tf"
  image  = var.image
  cpus   = 2
  memory = 2048
}

output "vm_name" {
  value = sentrad_vm.web.name
}
