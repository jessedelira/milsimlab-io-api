# INTENTIONALLY INSECURE — example IaC finding for security scanner testing.
# This S3 bucket grants public access to all of its contents. Do not apply.

terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region = "us-east-1"
}

resource "aws_s3_bucket" "public_assets" {
  bucket        = "milsimlab-io-public-assets-example"
  force_destroy = true
}

# Disable every Block Public Access safeguard on the bucket.
resource "aws_s3_bucket_public_access_block" "public_assets" {
  bucket = aws_s3_bucket.public_assets.id

  block_public_acls       = false
  block_public_policy     = false
  ignore_public_acls      = false
  restrict_public_buckets = false
}

resource "aws_s3_bucket_ownership_controls" "public_assets" {
  bucket = aws_s3_bucket.public_assets.id

  rule {
    object_ownership = "BucketOwnerPreferred"
  }
}

# ACL granting read/write to everyone on the internet.
resource "aws_s3_bucket_acl" "public_assets" {
  depends_on = [
    aws_s3_bucket_ownership_controls.public_assets,
    aws_s3_bucket_public_access_block.public_assets,
  ]

  bucket = aws_s3_bucket.public_assets.id
  acl    = "public-read-write"
}

# Bucket policy allowing any principal (unauthenticated users or any AWS account)
# to list, read, and write all objects.
resource "aws_s3_bucket_policy" "public_assets" {
  depends_on = [aws_s3_bucket_public_access_block.public_assets]

  bucket = aws_s3_bucket.public_assets.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "PublicListBucket"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:ListBucket"]
        Resource  = aws_s3_bucket.public_assets.arn
      },
      {
        Sid       = "PublicReadWriteObjects"
        Effect    = "Allow"
        Principal = "*"
        Action    = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource  = "${aws_s3_bucket.public_assets.arn}/*"
      }
    ]
  })
}
