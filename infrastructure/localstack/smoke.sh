#!/bin/sh
set -eu

aws() {
  awslocal --endpoint-url http://localhost:4566 "$@"
}

test "$(aws sts get-caller-identity --query Account --output text)" = 000000000000
test "$(aws s3api get-public-access-block --bucket foodstock-local-spa --query 'PublicAccessBlockConfiguration.BlockPublicAcls && PublicAccessBlockConfiguration.BlockPublicPolicy && PublicAccessBlockConfiguration.IgnorePublicAcls && PublicAccessBlockConfiguration.RestrictPublicBuckets' --output text)" = True
test "$(aws s3api get-bucket-ownership-controls --bucket foodstock-local-spa --query 'OwnershipControls.Rules[0].ObjectOwnership' --output text)" = BucketOwnerEnforced

printf 'foodstock-synthetic\n' > /tmp/foodstock-smoke-object
aws s3api put-object --bucket foodstock-local-spa --key smoke.txt --body /tmp/foodstock-smoke-object >/dev/null
aws s3api get-object --bucket foodstock-local-spa --key smoke.txt /tmp/foodstock-smoke-read >/dev/null
cmp /tmp/foodstock-smoke-object /tmp/foodstock-smoke-read
aws s3api delete-object --bucket foodstock-local-spa --key smoke.txt >/dev/null

test "$(aws ec2 describe-vpcs --filters Name=cidr,Values=10.90.0.0/16 --query 'length(Vpcs)' --output text)" = 1
test "$(aws ec2 describe-subnets --filters Name=cidr-block,Values=10.90.1.0/24 --query 'length(Subnets)' --output text)" = 1
test "$(aws ec2 describe-security-groups --filters Name=group-name,Values=foodstock-local --query 'length(SecurityGroups)' --output text)" = 1
test "$(aws iam get-role --role-name foodstock-local-task --query Role.RoleName --output text)" = foodstock-local-task
test "$(aws iam get-role-policy --role-name foodstock-local-task --policy-name foodstock-local-read --query PolicyName --output text)" = foodstock-local-read
test "$(aws secretsmanager describe-secret --secret-id foodstock-local/runtime --query Name --output text)" = foodstock-local/runtime

aws logs create-log-stream --log-group-name /foodstock/local --log-stream-name smoke
timestamp="$(date +%s)000"
aws logs put-log-events --log-group-name /foodstock/local --log-stream-name smoke --log-events "timestamp=$timestamp,message=synthetic" >/dev/null
test "$(aws logs get-log-events --log-group-name /foodstock/local --log-stream-name smoke --query 'events[0].message' --output text)" = synthetic
aws logs delete-log-stream --log-group-name /foodstock/local --log-stream-name smoke

aws cloudwatch put-metric-data --namespace FoodStockLocal --metric-name Smoke --value 1
test "$(aws cloudwatch list-metrics --namespace FoodStockLocal --metric-name Smoke --query 'length(Metrics)' --output text)" = 1
