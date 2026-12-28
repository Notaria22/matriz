output "usuario_matriz" {
  description = "Usuario de IAM que usa el backend de Matriz."
  value       = aws_iam_user.matriz.name
}

output "modelos_permitidos" {
  description = "Perfiles de inferencia que Matriz puede invocar."
  value       = local.perfiles_inferencia
}
