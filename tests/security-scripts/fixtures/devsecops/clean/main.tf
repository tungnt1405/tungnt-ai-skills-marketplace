resource "aws_security_group_rule" "https" {
  type        = "ingress"
  from_port   = 443
  to_port     = 443
  cidr_blocks = ["10.0.0.0/16"]
}

resource "google_project_iam_member" "viewer" {
  role = "roles/storage.objectViewer"
}
