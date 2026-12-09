resource "aws_security_group_rule" "ssh" {
  type        = "ingress"
  from_port   = 22
  to_port     = 22
  cidr_blocks = ["0.0.0.0/0"]
}

resource "aws_s3_bucket_acl" "public" {
  acl = "public-read"
}

resource "google_project_iam_member" "owner" {
  role = "roles/owner"
}
