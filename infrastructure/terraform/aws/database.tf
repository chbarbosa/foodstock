resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = local.data_subnets
}

resource "aws_db_parameter_group" "main" {
  name   = local.name
  family = "postgres17"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "main" {
  identifier                  = local.name
  engine                      = "postgres"
  engine_version              = var.database.engine_version
  instance_class              = var.database.instance_class
  allocated_storage           = var.database.allocated_storage
  storage_encrypted           = true
  db_name                     = "foodstock"
  username                    = "foodstock_admin"
  manage_master_user_password = true
  publicly_accessible         = false
  multi_az                    = var.database.multi_az
  db_subnet_group_name        = aws_db_subnet_group.main.name
  parameter_group_name        = aws_db_parameter_group.main.name
  vpc_security_group_ids      = [aws_security_group.boundary["data"].id]
  backup_retention_period     = var.database.backup_retention_period
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = var.database.final_snapshot
}
