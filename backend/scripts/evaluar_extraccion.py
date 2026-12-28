"""
Evalúa la extracción de datos con uno o varios modelos (OpenAI o Bedrock).

El proveedor se deduce del nombre del modelo: gpt-... va a OpenAI y el resto a Bedrock.

Estructura de la carpeta de casos:

    casos/
      caso_01/
        certificado.pdf
        minuta.pdf
        esperado.json

esperado.json indica, por archivo, el tipo correcto y los valores correctos:

    {
      "certificado.pdf": {
        "tipo": "certificado_gravamenes",
        "campos": {"numero_predio": "123456", "linderos[0].medida": "10,50 m"}
      }
    }

Uso dentro del contenedor del backend:

    python scripts/evaluar_extraccion.py --casos /app/uploads/evaluacion --generar-esperado
    python scripts/evaluar_extraccion.py --casos /app/uploads/evaluacion \
        --modelos gpt-6.1-terra us.amazon.nova-2-lite-v1:0 --salida /app/uploads/evaluacion/reporte.json

--generar-esperado crea esperado.json con lo que extrae el modelo, para que una persona
lo corrija a mano. No sobrescribe un esperado.json existente.
"""
import argparse
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.ia.analizador import analizar  # noqa: E402
from app.ia.cliente import ErrorIA, modelo_para  # noqa: E402
from app.ia.pdf import ErrorPDF, leer_pdf  # noqa: E402
from app.ia.verificacion import _recorrer  # noqa: E402


def normalizar(valor: str) -> str:
    valor = unicodedata.normalize("NFC", str(valor or "")).lower()
    return re.sub(r"\s+", " ", valor).strip(" .,;:")


def valores_extraidos(extraccion: dict | None) -> dict:
    if not extraccion:
        return {}
    return {ruta: campo.get("valor", "") for ruta, campo in _recorrer(extraccion, "")}


def generar_esperado(carpeta: Path, modelo: str) -> None:
    destino = carpeta / "esperado.json"
    if destino.exists():
        print(f"  {destino} ya existe, no se sobrescribe.")
        return
    esperado = {}
    for pdf_path in sorted(carpeta.glob("*.pdf")):
        try:
            pdf = leer_pdf(pdf_path.read_bytes())
            resultado = analizar(pdf, modelo_clasificar=modelo, modelo_extraer=modelo)
            campos = {r: v for r, v in valores_extraidos(resultado.extraccion).items() if v}
            esperado[pdf_path.name] = {"tipo": resultado.tipo, "campos": campos}
        except (ErrorPDF, ErrorIA) as e:
            esperado[pdf_path.name] = {"tipo": "", "campos": {}, "nota": str(e)}
    destino.write_text(json.dumps(esperado, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"  Generado {destino}. Revíselo y corrija los valores a mano antes de evaluar.")


def evaluar_caso(carpeta: Path, modelo: str) -> list[dict]:
    esperado = json.loads((carpeta / "esperado.json").read_text(encoding="utf-8"))
    filas = []
    for nombre, correcto in esperado.items():
        fila = {"caso": carpeta.name, "archivo": nombre, "modelo": modelo}
        try:
            pdf = leer_pdf((carpeta / nombre).read_bytes())
            resultado = analizar(pdf, modelo_clasificar=modelo, modelo_extraer=modelo)
        except (ErrorPDF, ErrorIA, OSError) as e:
            fila["error"] = str(e)
            filas.append(fila)
            continue

        extraidos = valores_extraidos(resultado.extraccion)
        campos = correcto.get("campos", {})
        aciertos = []
        fallos = []
        for ruta, valor_correcto in campos.items():
            obtenido = extraidos.get(ruta, "")
            (aciertos if normalizar(obtenido) == normalizar(valor_correcto) else fallos).append(
                {"campo": ruta, "esperado": valor_correcto, "obtenido": obtenido}
            )
        verificacion = resultado.verificacion or {}
        fila.update({
            "tipo_esperado": correcto.get("tipo"),
            "tipo_obtenido": resultado.tipo,
            "clasificacion_ok": resultado.tipo == correcto.get("tipo"),
            "campos_evaluados": len(campos),
            "campos_correctos": len(aciertos),
            "fallos": fallos,
            "citas_verificadas": verificacion.get("campos_verificados", 0),
            "citas_totales": verificacion.get("campos_con_valor", 0),
            "costo_usd": sum(ll.costo_usd for _, ll in resultado.llamadas),
            "duracion_ms": sum(ll.duracion_ms for _, ll in resultado.llamadas),
        })
        filas.append(fila)
    return filas


def resumir(filas: list[dict]) -> dict:
    validas = [f for f in filas if "error" not in f]
    evaluados = sum(f["campos_evaluados"] for f in validas)
    correctos = sum(f["campos_correctos"] for f in validas)
    citas = sum(f["citas_totales"] for f in validas)
    return {
        "archivos": len(filas),
        "archivos_con_error": len(filas) - len(validas),
        "clasificacion_correcta": sum(f["clasificacion_ok"] for f in validas),
        "precision_campos": round(correctos / evaluados, 4) if evaluados else None,
        "citas_verificadas": round(sum(f["citas_verificadas"] for f in validas) / citas, 4) if citas else None,
        "costo_total_usd": round(sum(f["costo_usd"] for f in validas), 6),
        "costo_promedio_por_archivo_usd": round(sum(f["costo_usd"] for f in validas) / len(validas), 6) if validas else None,
        "duracion_promedio_ms": int(sum(f["duracion_ms"] for f in validas) / len(validas)) if validas else None,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Evalúa la extracción de documentos con IA.")
    parser.add_argument("--casos", required=True, type=Path)
    parser.add_argument("--modelos", nargs="+", default=None)
    parser.add_argument("--generar-esperado", action="store_true")
    parser.add_argument("--salida", type=Path)
    args = parser.parse_args()
    args.modelos = args.modelos or [modelo_para("extraer")]

    carpetas = sorted(p for p in args.casos.iterdir() if p.is_dir())
    if not carpetas:
        sys.exit(f"No hay casos en {args.casos}")

    if args.generar_esperado:
        for carpeta in carpetas:
            print(f"Caso {carpeta.name}")
            generar_esperado(carpeta, args.modelos[0])
        return

    reporte = {}
    for modelo in args.modelos:
        filas = []
        for carpeta in carpetas:
            if not (carpeta / "esperado.json").exists():
                print(f"  {carpeta.name}: falta esperado.json, se omite.")
                continue
            filas.extend(evaluar_caso(carpeta, modelo))
        reporte[modelo] = {"resumen": resumir(filas), "detalle": filas}

    for modelo, datos in reporte.items():
        r = datos["resumen"]
        print(f"\n=== {modelo} ===")
        print(f"Archivos: {r['archivos']} (con error: {r['archivos_con_error']})")
        print(f"Clasificación correcta: {r['clasificacion_correcta']}")
        print(f"Precisión de campos: {r['precision_campos']}")
        print(f"Citas verificadas: {r['citas_verificadas']}")
        print(f"Costo total: ${r['costo_total_usd']}  |  por archivo: ${r['costo_promedio_por_archivo_usd']}")
        print(f"Duración promedio: {r['duracion_promedio_ms']} ms")

    if args.salida:
        args.salida.write_text(json.dumps(reporte, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
        print(f"\nReporte completo en {args.salida}")


if __name__ == "__main__":
    main()
