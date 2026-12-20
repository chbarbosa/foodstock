variable "region" {
  type = string
}

variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id)) && var.account_id != "000000000000"
    error_message = "Supply an approved real AWS account ID."
  }
}

variable "environment" {
  type = string
  validation {
    condition     = can(regex("^[a-z][a-z0-9-]{1,15}$", var.environment))
    error_message = "Supply a short environment name."
  }
}

variable "network" {
  type = object({
    cidr = string
    zones = map(object({
      ingress = string
      app     = string
      data    = string
    }))
    cloudfront_security_group_id = optional(string)
    cloudfront_prefix_list_id    = optional(string)
  })
  validation {
    condition     = length(var.network.zones) == 2
    error_message = "Exactly two approved Availability Zones are required."
  }
  validation {
    condition = (
      (var.network.cloudfront_security_group_id != null) !=
      (var.network.cloudfront_prefix_list_id != null)
    )
    error_message = "Supply either the reviewed bootstrap prefix list or the final CloudFront security group."
  }
}

variable "deployment" {
  type = object({
    image_digest       = string
    cpu                = number
    memory             = number
    desired_count      = number
    port               = number
    readiness_path     = string
    migration_command  = list(string)
    log_retention_days = number
  })
  validation {
    condition = (
      can(regex("^sha256:[0-9a-f]{64}$", var.deployment.image_digest)) &&
      var.deployment.desired_count >= 1 &&
      length(var.deployment.migration_command) > 0
    )
    error_message = "An immutable image digest, positive task count and migration command are required."
  }
}

variable "database" {
  type = object({
    engine_version          = string
    instance_class          = string
    allocated_storage       = number
    backup_retention_period = number
    multi_az                = bool
    final_snapshot          = string
  })
  validation {
    condition     = startswith(var.database.engine_version, "17.") && var.database.backup_retention_period > 0
    error_message = "Use an approved PostgreSQL 17 minor version and enable backups."
  }
}

variable "edge" {
  type = object({
    bucket_name            = string
    viewer_domain          = string
    origin_domain          = string
    viewer_certificate_arn = string
    origin_certificate_arn = string
  })
}

variable "github" {
  type = object({
    repository          = string
    publish_environment = string
    release_environment = string
    oidc_provider_arn   = string
  })
  validation {
    condition     = var.github.publish_environment != var.github.release_environment
    error_message = "Use distinct protected publish and release environments."
  }
}

locals {
  name = "foodstock-${var.environment}"
}
