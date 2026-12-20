mock_provider "aws" {
  override_during = plan
}

# Explicit synthetic computed outputs let the plan assertions evaluate
# resource references without contacting AWS.

override_resource {
  target          = aws_security_group.boundary["alb"]
  override_during = plan
  values = {
    id = "sg-0123456789abcde01"
  }
}

override_resource {
  target          = aws_ecr_repository.backend
  override_during = plan
  values = {
    repository_url = "111111111111.dkr.ecr.us-east-1.amazonaws.com/foodstock-test-backend"
  }
}

override_resource {
  target          = aws_secretsmanager_secret.task["runtime"]
  override_during = plan
  values = {
    arn = "arn:aws:secretsmanager:us-east-1:111111111111:secret:foodstock-test/runtime-abc123"
  }
}

override_resource {
  target          = aws_secretsmanager_secret.task["dispatcher"]
  override_during = plan
  values = {
    arn = "arn:aws:secretsmanager:us-east-1:111111111111:secret:foodstock-test/dispatcher-abc123"
  }
}

override_resource {
  target          = aws_secretsmanager_secret.task["migration"]
  override_during = plan
  values = {
    arn = "arn:aws:secretsmanager:us-east-1:111111111111:secret:foodstock-test/migration-abc123"
  }
}

override_resource {
  target          = aws_secretsmanager_secret.task["jwt"]
  override_during = plan
  values = {
    arn = "arn:aws:secretsmanager:us-east-1:111111111111:secret:foodstock-test/jwt-abc123"
  }
}

override_resource {
  target          = aws_security_group.boundary["app"]
  override_during = plan
  values = {
    id = "sg-0123456789abcde02"
  }
}

override_resource {
  target          = aws_security_group.boundary["migration"]
  override_during = plan
  values = {
    id = "sg-0123456789abcde03"
  }
}

override_resource {
  target          = aws_security_group.boundary["data"]
  override_during = plan
  values = {
    id = "sg-0123456789abcde04"
  }
}

override_resource {
  target          = aws_lb.api
  override_during = plan
  values = {
    arn = "arn:aws:elasticloadbalancing:us-east-1:111111111111:loadbalancer/app/foodstock-test-api/1111111111111111"
  }
}

override_resource {
  target          = aws_cloudfront_vpc_origin.api
  override_during = plan
  values = {
    id = "vo_1234567890abcdef"
  }
}

override_resource {
  target          = aws_cloudfront_origin_access_control.spa
  override_during = plan
  values = {
    id = "E0000000000001"
  }
}

override_resource {
  target          = aws_cloudfront_distribution.main
  override_during = plan
  values = {
    arn = "arn:aws:cloudfront::111111111111:distribution/E0000000000002"
  }
}

override_resource {
  target          = aws_s3_bucket.spa
  override_during = plan
  values = {
    arn                         = "arn:aws:s3:::foodstock-static-synthetic-test"
    bucket_regional_domain_name = "foodstock-static-synthetic-test.s3.us-east-1.amazonaws.com"
  }
}

override_resource {
  target          = aws_cloudfront_cache_policy.api
  override_during = plan
  values = {
    id = "11111111-1111-1111-1111-111111111111"
  }
}

override_resource {
  target          = aws_cloudfront_cache_policy.spa
  override_during = plan
  values = {
    id = "22222222-2222-2222-2222-222222222222"
  }
}

override_resource {
  target          = aws_cloudfront_origin_request_policy.api
  override_during = plan
  values = {
    id = "33333333-3333-3333-3333-333333333333"
  }
}

override_resource {
  target          = aws_cloudfront_response_headers_policy.api
  override_during = plan
  values = {
    id = "44444444-4444-4444-4444-444444444444"
  }
}

override_resource {
  target          = aws_iam_role.execution["app"]
  override_during = plan
  values = {
    arn = "arn:aws:iam::111111111111:role/foodstock-test-app-execution"
  }
}

override_resource {
  target          = aws_iam_role.application["app"]
  override_during = plan
  values = {
    arn = "arn:aws:iam::111111111111:role/foodstock-test-app-application"
  }
}

override_resource {
  target          = aws_iam_role.execution["migration"]
  override_during = plan
  values = {
    arn = "arn:aws:iam::111111111111:role/foodstock-test-migration-execution"
  }
}

override_resource {
  target          = aws_iam_role.application["migration"]
  override_during = plan
  values = {
    arn = "arn:aws:iam::111111111111:role/foodstock-test-migration-application"
  }
}

variables {
  region      = "us-east-1"
  account_id  = "111111111111"
  environment = "test"
  network = {
    cidr = "10.90.0.0/16"
    zones = {
      us-east-1a = { ingress = "10.90.1.0/24", app = "10.90.2.0/24", data = "10.90.3.0/24" }
      us-east-1b = { ingress = "10.90.4.0/24", app = "10.90.5.0/24", data = "10.90.6.0/24" }
    }
    cloudfront_security_group_id = "sg-0123456789abcdef0"
  }
  deployment = {
    image_digest       = "sha256:1111111111111111111111111111111111111111111111111111111111111111"
    desired_count      = 1
    cpu                = 256
    memory             = 512
    port               = 3000
    readiness_path     = "/health"
    migration_command  = ["npm", "run", "migrate"]
    log_retention_days = 7
  }
  database = {
    engine_version          = "17.12"
    instance_class          = "db.t4g.micro"
    allocated_storage       = 20
    backup_retention_period = 7
    multi_az                = false
    final_snapshot          = "foodstock-test-final"
  }
  edge = {
    bucket_name            = "foodstock-static-synthetic-test"
    viewer_domain          = "app.example.invalid"
    origin_domain          = "api.example.invalid"
    viewer_certificate_arn = "arn:aws:acm:us-east-1:111111111111:certificate/11111111-1111-1111-1111-111111111111"
    origin_certificate_arn = "arn:aws:acm:us-east-1:111111111111:certificate/22222222-2222-2222-2222-222222222222"
  }
  github = {
    repository          = "chbarbosa/foodstock"
    publish_environment = "test-publish"
    release_environment = "test-release"
    oidc_provider_arn   = "arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com"
  }
}

run "approved_architecture" {
  command = plan

  assert {
    condition     = length(aws_subnet.private) == 6 && alltrue([for subnet in aws_subnet.private : !subnet.map_public_ip_on_launch])
    error_message = "Six private tier subnets across two zones are required."
  }
  assert {
    condition = (
      aws_lb.api.internal &&
      aws_lb_listener.https.protocol == "HTTPS" &&
      aws_lb_target_group.api.target_type == "ip" &&
      !one(aws_ecs_service.api.network_configuration).assign_public_ip
    )
    error_message = "API traffic must use the internal HTTPS ALB and private task IPs."
  }
  assert {
    condition = (
      aws_vpc_security_group_ingress_rule.cloudfront.referenced_security_group_id == var.network.cloudfront_security_group_id &&
      aws_vpc_security_group_ingress_rule.cloudfront.prefix_list_id == null &&
      aws_vpc_security_group_ingress_rule.cloudfront.security_group_id == aws_security_group.boundary["alb"].id &&
      aws_vpc_security_group_ingress_rule.app.referenced_security_group_id == aws_security_group.boundary["alb"].id &&
      aws_vpc_security_group_ingress_rule.app.security_group_id == aws_security_group.boundary["app"].id &&
      toset(keys(aws_vpc_security_group_ingress_rule.database)) == toset(["app", "migration"]) &&
      alltrue([for task, rule in aws_vpc_security_group_ingress_rule.database :
        rule.from_port == 5432 && rule.to_port == 5432 &&
        rule.security_group_id == aws_security_group.boundary["data"].id &&
        rule.referenced_security_group_id == aws_security_group.boundary[task].id
      ])
    )
    error_message = "The approved ingress boundaries and PostgreSQL port are required."
  }
  assert {
    condition = (
      !aws_db_instance.main.publicly_accessible &&
      aws_db_instance.main.storage_encrypted &&
      aws_db_instance.main.manage_master_user_password &&
      aws_db_instance.main.deletion_protection &&
      aws_db_instance.main.backup_retention_period > 0
    )
    error_message = "RDS must be private, encrypted, recoverable and use a managed admin secret."
  }
  assert {
    condition = (
      aws_ecr_repository.backend.image_tag_mutability == "IMMUTABLE" &&
      aws_ecs_service.api.desired_count >= 1 &&
      one(aws_ecs_service.api.deployment_circuit_breaker).rollback &&
      alltrue([for task in aws_ecs_task_definition.task : strcontains(jsondecode(task.container_definitions)[0].image, "@sha256:")])
    )
    error_message = "ECS must use immutable images and enable rollback."
  }
  assert {
    condition = (
      length(aws_iam_role.execution) == 2 &&
      length(aws_iam_role.application) == 2 &&
      length(toset(concat([for role in aws_iam_role.execution : role.arn], [for role in aws_iam_role.application : role.arn]))) == 4 &&
      alltrue([for task, definition in aws_ecs_task_definition.task : definition.execution_role_arn == aws_iam_role.execution[task].arn && definition.task_role_arn == aws_iam_role.application[task].arn]) &&
      length(aws_secretsmanager_secret.task) == 4 &&
      tomap({ for secret in jsondecode(aws_ecs_task_definition.task["migration"].container_definitions)[0].secrets : secret.name => secret.valueFrom }) ==
      tomap({ PRISMA_MIGRATION_DATABASE_URL = aws_secretsmanager_secret.task["migration"].arn }) &&
      tomap({ for secret in jsondecode(aws_ecs_task_definition.task["app"].container_definitions)[0].secrets : secret.name => secret.valueFrom }) ==
      tomap({
        DATABASE_URL            = aws_secretsmanager_secret.task["runtime"].arn
        DISPATCHER_DATABASE_URL = aws_secretsmanager_secret.task["dispatcher"].arn
        JWT_SECRET              = aws_secretsmanager_secret.task["jwt"].arn
      }) &&
      tolist(jsondecode(aws_ecs_task_definition.task["migration"].container_definitions)[0].command) == var.deployment.migration_command
    )
    error_message = "Separate app and migration roles and secret references are required."
  }
  assert {
    condition = (
      aws_s3_bucket_public_access_block.spa.block_public_acls &&
      aws_s3_bucket_public_access_block.spa.block_public_policy &&
      aws_s3_bucket_public_access_block.spa.ignore_public_acls &&
      aws_s3_bucket_public_access_block.spa.restrict_public_buckets &&
      one(aws_s3_bucket_ownership_controls.spa.rule).object_ownership == "BucketOwnerEnforced" &&
      aws_cloudfront_origin_access_control.spa.signing_behavior == "always" &&
      aws_cloudfront_origin_access_control.spa.signing_protocol == "sigv4" &&
      one([for origin in aws_cloudfront_distribution.main.origin : origin.origin_access_control_id if origin.origin_id == "spa"]) == aws_cloudfront_origin_access_control.spa.id &&
      jsondecode(aws_s3_bucket_policy.spa.policy).Statement[0].Principal.Service == "cloudfront.amazonaws.com" &&
      jsondecode(aws_s3_bucket_policy.spa.policy).Statement[0].Condition.StringEquals["AWS:SourceArn"] == aws_cloudfront_distribution.main.arn
    )
    error_message = "SPA assets require private S3 access and signed CloudFront requests."
  }
  assert {
    condition = (
      aws_cloudfront_cache_policy.api.default_ttl == 0 &&
      aws_cloudfront_cache_policy.api.max_ttl == 0 &&
      aws_cloudfront_cache_policy.api.min_ttl == 0 &&
      one(aws_cloudfront_origin_request_policy.api.headers_config).header_behavior == "allViewer" &&
      one(aws_cloudfront_origin_request_policy.api.query_strings_config).query_string_behavior == "all" &&
      one(one(aws_cloudfront_response_headers_policy.api.custom_headers_config).items).value == "no-store" &&
      one(aws_cloudfront_distribution.main.default_cache_behavior).cache_policy_id == aws_cloudfront_cache_policy.spa.id &&
      toset([for behavior in aws_cloudfront_distribution.main.ordered_cache_behavior : behavior.path_pattern]) == toset(["/auth", "/auth/*", "/me", "/me/*", "/restaurants", "/restaurants/*"]) &&
      alltrue([for behavior in aws_cloudfront_distribution.main.ordered_cache_behavior :
        behavior.target_origin_id == "api" && behavior.viewer_protocol_policy == "https-only" &&
        behavior.cache_policy_id == aws_cloudfront_cache_policy.api.id &&
        behavior.origin_request_policy_id == aws_cloudfront_origin_request_policy.api.id &&
        behavior.response_headers_policy_id == aws_cloudfront_response_headers_policy.api.id &&
        toset(behavior.allowed_methods) == toset(["DELETE", "GET", "HEAD", "OPTIONS", "PATCH", "POST", "PUT"]) &&
        length(behavior.function_association) == 0
      ]) &&
      one(aws_cloudfront_vpc_origin.api.vpc_origin_endpoint_config).arn == aws_lb.api.arn &&
      one(aws_cloudfront_vpc_origin.api.vpc_origin_endpoint_config).origin_protocol_policy == "https-only" &&
      one([for origin in aws_cloudfront_distribution.main.origin : one(origin.vpc_origin_config).vpc_origin_id if origin.origin_id == "api"]) == aws_cloudfront_vpc_origin.api.id &&
      alltrue([for response in aws_cloudfront_distribution.main.custom_error_response : response.error_caching_min_ttl == 0])
    )
    error_message = "All API paths must be uncached, HTTPS-only and forwarded without SPA rewriting."
  }
}
