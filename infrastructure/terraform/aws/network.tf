resource "aws_vpc" "main" {
  cidr_block           = var.network.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
}

resource "aws_internet_gateway" "cloudfront" {
  vpc_id = aws_vpc.main.id
}

locals {
  subnets = merge([
    for zone, cidrs in var.network.zones : {
      for tier, cidr in cidrs : "${zone}/${tier}" => {
        zone = zone
        tier = tier
        cidr = cidr
      }
    }
  ]...)
}

resource "aws_subnet" "private" {
  for_each                = local.subnets
  vpc_id                  = aws_vpc.main.id
  availability_zone       = each.value.zone
  cidr_block              = each.value.cidr
  map_public_ip_on_launch = false
}

resource "aws_route_table" "private" {
  for_each = toset(["ingress", "app", "data"])
  vpc_id   = aws_vpc.main.id
}

resource "aws_route_table_association" "private" {
  for_each       = local.subnets
  subnet_id      = aws_subnet.private[each.key].id
  route_table_id = aws_route_table.private[each.value.tier].id
}

locals {
  ingress_subnets = [for key, subnet in aws_subnet.private : subnet.id if local.subnets[key].tier == "ingress"]
  app_subnets     = [for key, subnet in aws_subnet.private : subnet.id if local.subnets[key].tier == "app"]
  data_subnets    = [for key, subnet in aws_subnet.private : subnet.id if local.subnets[key].tier == "data"]
}

resource "aws_security_group" "boundary" {
  for_each    = toset(["alb", "app", "migration", "data", "endpoints"])
  name        = "${local.name}-${each.key}"
  description = "FoodStock ${each.key} boundary"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "cloudfront" {
  security_group_id            = aws_security_group.boundary["alb"].id
  referenced_security_group_id = var.network.cloudfront_security_group_id
  prefix_list_id               = var.network.cloudfront_prefix_list_id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_ingress_rule" "app" {
  security_group_id            = aws_security_group.boundary["app"].id
  referenced_security_group_id = aws_security_group.boundary["alb"].id
  ip_protocol                  = "tcp"
  from_port                    = var.deployment.port
  to_port                      = var.deployment.port
}

resource "aws_vpc_security_group_egress_rule" "alb" {
  security_group_id            = aws_security_group.boundary["alb"].id
  referenced_security_group_id = aws_security_group.boundary["app"].id
  ip_protocol                  = "tcp"
  from_port                    = var.deployment.port
  to_port                      = var.deployment.port
}

resource "aws_vpc_security_group_ingress_rule" "database" {
  for_each                     = toset(["app", "migration"])
  security_group_id            = aws_security_group.boundary["data"].id
  referenced_security_group_id = aws_security_group.boundary[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_egress_rule" "database" {
  for_each                     = toset(["app", "migration"])
  security_group_id            = aws_security_group.boundary[each.key].id
  referenced_security_group_id = aws_security_group.boundary["data"].id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

# Candidate private endpoint topology; cost and regional availability require review.
resource "aws_vpc_endpoint" "interface" {
  for_each            = toset(["ecr.api", "ecr.dkr", "secretsmanager", "logs"])
  vpc_id              = aws_vpc.main.id
  service_name        = "com.amazonaws.${var.region}.${each.key}"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = local.app_subnets
  security_group_ids  = [aws_security_group.boundary["endpoints"].id]
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.main.id
  service_name      = "com.amazonaws.${var.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private["app"].id]
}

resource "aws_vpc_security_group_ingress_rule" "endpoints" {
  for_each                     = toset(["app", "migration"])
  security_group_id            = aws_security_group.boundary["endpoints"].id
  referenced_security_group_id = aws_security_group.boundary[each.key].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_egress_rule" "endpoints" {
  for_each                     = toset(["app", "migration"])
  security_group_id            = aws_security_group.boundary[each.key].id
  referenced_security_group_id = aws_security_group.boundary["endpoints"].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
}

resource "aws_vpc_security_group_egress_rule" "s3" {
  for_each          = toset(["app", "migration"])
  security_group_id = aws_security_group.boundary[each.key].id
  prefix_list_id    = aws_vpc_endpoint.s3.prefix_list_id
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
