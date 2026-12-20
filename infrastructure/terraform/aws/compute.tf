resource "aws_ecr_repository" "backend" {
  name                 = "${local.name}-backend"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_ecr_lifecycle_policy" "backend" {
  repository = aws_ecr_repository.backend.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Remove old untagged images"
      selection    = { tagStatus = "untagged", countType = "sinceImagePushed", countUnit = "days", countNumber = 30 }
      action       = { type = "expire" }
    }]
  })
}

locals {
  task_secrets = {
    app = {
      DATABASE_URL            = "runtime"
      DISPATCHER_DATABASE_URL = "dispatcher"
      JWT_SECRET              = "jwt"
    }
    migration = { PRISMA_MIGRATION_DATABASE_URL = "migration" }
  }
}

resource "aws_cloudwatch_log_group" "task" {
  for_each          = local.task_secrets
  name              = "/foodstock/${var.environment}/${each.key}"
  retention_in_days = var.deployment.log_retention_days
}

resource "aws_ecs_cluster" "main" {
  name = local.name
}

resource "aws_lb" "api" {
  name               = "${local.name}-api"
  internal           = true
  load_balancer_type = "application"
  subnets            = local.ingress_subnets
  security_groups    = [aws_security_group.boundary["alb"].id]
}

resource "aws_lb_target_group" "api" {
  name        = "${local.name}-api"
  target_type = "ip"
  protocol    = "HTTP"
  port        = var.deployment.port
  vpc_id      = aws_vpc.main.id

  health_check {
    path    = var.deployment.readiness_path
    matcher = "200"
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.api.arn
  port              = 443
  protocol          = "HTTPS"
  certificate_arn   = var.edge.origin_certificate_arn
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }
}

resource "aws_ecs_task_definition" "task" {
  for_each                 = local.task_secrets
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.deployment.cpu
  memory                   = var.deployment.memory
  execution_role_arn       = aws_iam_role.execution[each.key].arn
  task_role_arn            = aws_iam_role.application[each.key].arn

  container_definitions = jsonencode([merge({
    name      = each.key
    image     = "${aws_ecr_repository.backend.repository_url}@${var.deployment.image_digest}"
    essential = true
    secrets   = [for name, secret in each.value : { name = name, valueFrom = aws_secretsmanager_secret.task[secret].arn }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.task[each.key].name
        awslogs-region        = var.region
        awslogs-stream-prefix = each.key
      }
    }
    }, {
    for key, value in {
      portMappings = [{ containerPort = var.deployment.port, protocol = "tcp" }]
      environment  = [{ name = "PORT", value = tostring(var.deployment.port) }]
      stopTimeout  = 120
    } : key => value if each.key == "app"
    }, {
    for key, value in {
      command = var.deployment.migration_command
    } : key => value if each.key == "migration"
  })])
}

resource "aws_ecs_service" "api" {
  name            = local.name
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.task["app"].arn
  desired_count   = var.deployment.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = local.app_subnets
    security_groups  = [aws_security_group.boundary["app"].id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "app"
    container_port   = var.deployment.port
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  depends_on = [aws_lb_listener.https, aws_iam_role_policy.execution]
}

resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  alarm_name          = "${local.name}-unhealthy-api-target"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "UnHealthyHostCount"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "missing"
  dimensions = {
    LoadBalancer = aws_lb.api.arn_suffix
    TargetGroup  = aws_lb_target_group.api.arn_suffix
  }
}
