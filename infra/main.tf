data "aws_caller_identity" "actual" {}

locals {
  cuenta = data.aws_caller_identity.actual.account_id

  perfiles_inferencia = [
    for m in var.modelos_permitidos :
    "arn:aws:bedrock:${var.region}:${local.cuenta}:inference-profile/us.${m}"
  ]

  modelos_base = [
    for m in var.modelos_permitidos :
    "arn:aws:bedrock:*::foundation-model/${m}"
  ]
}

resource "aws_iam_user" "matriz" {
  name = "matriz-${var.entorno}"
  path = "/aplicaciones/"
}

data "aws_iam_policy_document" "invocar_modelos" {
  statement {
    sid    = "InvocarPerfilesUS"
    effect = "Allow"
    actions = [
      "bedrock:InvokeModel",
      "bedrock:InvokeModelWithResponseStream",
    ]
    resources = local.perfiles_inferencia
  }

  statement {
    sid    = "InvocarModelosBaseViaPerfilUS"
    effect = "Allow"
    actions = [
      "bedrock:InvokeModel",
      "bedrock:InvokeModelWithResponseStream",
    ]
    resources = local.modelos_base

    condition {
      test     = "StringLike"
      variable = "bedrock:InferenceProfileArn"
      values   = local.perfiles_inferencia
    }
  }
}

resource "aws_iam_policy" "invocar_modelos" {
  name        = "matriz-${var.entorno}-invocar-modelos"
  description = "Permite a Matriz invocar solo los modelos de Bedrock autorizados, por los perfiles de inferencia de EE. UU."
  policy      = data.aws_iam_policy_document.invocar_modelos.json
}

resource "aws_iam_user_policy_attachment" "matriz" {
  user       = aws_iam_user.matriz.name
  policy_arn = aws_iam_policy.invocar_modelos.arn
}
