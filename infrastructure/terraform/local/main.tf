terraform {
  required_version = "= 1.16.2"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.70.0"
    }
  }

  backend "local" {
    path = "/run/foodstock/terraform.tfstate"
  }
}

provider "aws" {
  region                      = "us-east-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  s3_use_path_style           = true

  endpoints {
    s3             = "http://localstack:4566"
    s3control      = "http://localstack:4566"
    ec2            = "http://localstack:4566"
    iam            = "http://localstack:4566"
    sts            = "http://localstack:4566"
    secretsmanager = "http://localstack:4566"
    cloudwatch     = "http://localstack:4566"
    logs           = "http://localstack:4566"
  }
}

data "aws_caller_identity" "local" {}

resource "terraform_data" "local_account" {
  lifecycle {
    precondition {
      condition     = data.aws_caller_identity.local.account_id == "000000000000"
      error_message = "LocalStack synthetic account required."
    }
  }
}

resource "aws_s3_bucket" "spa" {
  bucket     = "foodstock-local-spa"
  depends_on = [terraform_data.local_account]
}

resource "aws_s3_bucket_public_access_block" "spa" {
  bucket                  = aws_s3_bucket.spa.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "spa" {
  bucket = aws_s3_bucket.spa.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_vpc" "smoke" {
  cidr_block = "10.90.0.0/16"
  depends_on = [terraform_data.local_account]
}

resource "aws_subnet" "smoke" {
  vpc_id                  = aws_vpc.smoke.id
  cidr_block              = "10.90.1.0/24"
  map_public_ip_on_launch = false
}

resource "aws_security_group" "smoke" {
  name        = "foodstock-local"
  description = "Synthetic metadata only"
  vpc_id      = aws_vpc.smoke.id
}

resource "aws_iam_role" "smoke" {
  name = "foodstock-local-task"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
  depends_on = [terraform_data.local_account]
}

resource "aws_iam_role_policy" "smoke" {
  name = "foodstock-local-read"
  role = aws_iam_role.smoke.name
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.spa.arn}/*" }]
  })
}

resource "aws_secretsmanager_secret" "smoke" {
  name                    = "foodstock-local/runtime"
  recovery_window_in_days = 0
  depends_on              = [terraform_data.local_account]
}

resource "aws_cloudwatch_log_group" "smoke" {
  name              = "/foodstock/local"
  retention_in_days = 1
  depends_on        = [terraform_data.local_account]
}
