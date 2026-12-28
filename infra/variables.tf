variable "region" {
  description = "Región donde Matriz llama a Bedrock."
  type        = string
  default     = "us-east-1"
}

variable "aws_profile" {
  description = "Perfil de la AWS CLI con el que se aplica Terraform."
  type        = string
  default     = "matriz"
}

variable "entorno" {
  description = "Nombre del entorno: pruebas (msi-server) o produccion (notaría)."
  type        = string
  default     = "pruebas"
}

variable "modelos_permitidos" {
  description = "IDs base de los modelos de Bedrock que Matriz puede invocar (sin el prefijo us.)."
  type        = list(string)
  default = [
    "amazon.nova-2-lite-v1:0",
  ]
}
