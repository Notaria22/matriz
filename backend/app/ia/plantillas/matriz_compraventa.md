# Plantilla maestra: matriz de compraventa

Versión: 2026-12-29.1
Origen: app/templates/compraventa.docx (texto aprobado por la notaría).

Cómo se lee este archivo:
- `## SECCIÓN <id>` es un bloque de la matriz. La IA redacta cada sección en ese orden.
- `[CLÁUSULA <id>]` dentro de una sección marca dónde va una cláusula condicional.
- `### CLÁUSULA <id>` define el texto de esa cláusula y su condición. Las condiciones las
  evalúa el sistema con los datos verificados; la IA solo incluye las que el sistema le indica.
- `### MODELO <id>` es el texto que se repite por cada compareciente.
- `{{marcador}}` es un dato. La IA nunca escribe datos: deja el marcador tal cual. `cN` es el
  compareciente número N (c1, c2, ...).
- Lo que está entre `[[` y `]]` es opcional: se escribe solo si existen todos sus marcadores.

## SECCIÓN comparecencia

En la ciudad de San Francisco de Quito, Distrito Metropolitano, Capital de la República del Ecuador, hoy {{fecha_notarial}}, ante mí, {{notario}}, {{titulo_notario}}[CLÁUSULA accion_personal], comparecen a la celebración de la presente escritura pública de {{tipo_contrato}}, por una parte: [VENDEDORES], a quien en adelante se le denominará como "LA PARTE VENDEDORA"; y, por otra parte: [COMPRADORES], a quien en adelante se le denominará como "LA PARTE COMPRADORA".

### MODELO compareciente_persona

{{cN.numero}}.- {{cN.articulo}} {{cN.nombre_completo}}, de nacionalidad {{cN.nacionalidad}}, con cédula de ciudadanía número {{cN.cedula_letras}} ({{cN.cedula}}), de {{cN.edad_letras}} ({{cN.edad}}) años de edad, {{cN.profesion_ocupacion}}[[, teléfono celular número {{cN.telefono_letras}} ({{cN.telefono}})]][[, con domicilio electrónico {{cN.email}}]], por sus propios derechos, de estado civil {{cN.estado_civil_texto}}, domiciliado físicamente en {{cN.direccion}}

Reglas del modelo:
- [VENDEDORES] y [COMPRADORES] se reemplazan por el modelo de cada compareciente de esa parte, en el orden indicado, separados por "; y, ".
- Si una parte tiene varios comparecientes, "a quien en adelante se le denominará" pasa a "a quienes en adelante se les denominará".
- "domiciliado" concuerda con el género del compareciente ("domiciliada" para una mujer).

### CLÁUSULA accion_personal (condición: el notario es suplente y tiene acción de personal)

, según acción de personal número {{accion_personal_letras}}

## SECCIÓN principios

Para proceder a autorizar la presente escritura, mi actuación se enmarca en el estricto cumplimiento de los principios de la administración pública, en el respeto de los derechos de los usuarios garantizados en la Constitución de la República;[CLÁUSULA tercera_edad] y, he procedido conforme a lo determinado en la Ley Notarial.

### CLÁUSULA tercera_edad (condición: algún compareciente tiene 65 años o más)

 he cumplido con los estándares determinados por la Corte Constitucional de la República del Ecuador, en la sentencia número ochocientos treinta y dos guion veinte guion JP barra inclinada veinte y uno (832-20-JP/21), respecto de la intervención de adultos mayores;

## SECCIÓN capacidad

En consecuencia, dentro de la reunión practicada en forma conjunta y por separado con los comparecientes, quienes han exhibido los documentos que habilitan su intervención, observo que son de nacionalidad ecuatoriana, [CLÁUSULA interprete]Los comparecientes son legalmente capaces para contratar y obligarse; que acuden al otorgamiento del presente instrumento en forma libre y voluntaria, manifestando que su actuación no obedece a ningún tipo de coacción, amenazas, temor reverencial, promesa o seducción; expresan conocer el contenido del contrato que desean otorgar, declarando saber sus consecuencias, obligaciones y derechos puesto que refieren haber recibido asesoría jurídica de su abogado patrocinador; así como en este despacho se les ha brindado claras explicaciones. En atención a los resultados de la audiencia notarial practicada con los comparecientes, aprecio que las partes se encuentran instruidas en su objeto y resultados; en consecuencia, queda legal y formalmente receptada su exteriorización de voluntad, que se inserta dentro de la presente escritura pública. [CLÁUSULA discapacidad_intelectual][CLÁUSULA no_vidente_capacidad]

Reglas de la sección:
- Si algún compareciente no es de nacionalidad ecuatoriana y no necesita intérprete, la frase "observo que son de nacionalidad ecuatoriana" se ajusta para indicar su nacionalidad, sin cambiar nada más.

### CLÁUSULA interprete (por compareciente; condición: el compareciente no habla castellano)

Excepto el compareciente descrito en el numeral {{cN.numero}} precedente, quien es de nacionalidad {{cN.nacionalidad}}, que no habla castellano, ante lo que conforme a lo determinado en el numeral cinco del artículo veinte y nueve de la Ley Notarial, nombro y juramento como intérprete {{cN.interprete_articulo}} {{cN.interprete_nombre}}, quien declara bajo juramento conocer los idiomas {{cN.interprete_idioma}} y castellano, a fin de que ejecute la traducción simultánea del texto escriturario. 

### CLÁUSULA discapacidad_intelectual (por compareciente; condición: el compareciente tiene discapacidad intelectual)

Adicionalmente, al ser el compareciente descrito en el numeral {{cN.numero}} precedente, una persona calificada por el Ministerio de Salud Pública con discapacidad tipo {{cN.tipo_discapacidad}}, que se encuentra orientada espacial y temporalmente, que discierne con su pensamiento un razonamiento lógico que le permite comprender y por lo tanto expresar su voluntad en forma consciente, en aplicación a lo dispuesto en la sentencia número 10-24-EE/24 dictada por la Corte Constitucional y demás tratados internacionales, respetando sus derechos se autoriza su intervención puesto que entiende las consecuencias jurídicas que su actuación proyecta. 

### CLÁUSULA no_vidente_capacidad (por compareciente; condición: el compareciente es no vidente y no tiene discapacidad intelectual)

Adicionalmente, siendo el compareciente descrito en el numeral {{cN.numero}} precedente, una persona calificada por el Ministerio de Salud Pública con discapacidad tipo {{cN.tipo_discapacidad}}, que se encuentra orientada espacial y temporalmente, discierne con un razonamiento lógico que le permite comprender y, por lo tanto, expresar su voluntad de forma consciente. Respetando sus derechos, se autoriza su intervención puesto que entiende las consecuencias jurídicas que su actuación proyecta. 

## SECCIÓN minuta

Doy fe de conocer a los comparecientes por haber exhibido sus cédulas de ciudadanía, que con su autorización he procedido a verificar en el Sistema Nacional de Identificación Ciudadana del Registro Civil, quienes solicitan elevar a escritura pública la minuta cuyo contenido se transcribe: {{minuta}} Hasta aquí la minuta firmada por {{abogado_articulo}} {{abogado_nombre}}, con Matrícula número {{abogado_matricula_letras}}[CLÁUSULA abogado_judicatura][CLÁUSULA abogado_colegio], misma que queda elevada a escritura pública con todo el valor legal.

### CLÁUSULA abogado_judicatura (condición: la matrícula del abogado es del Consejo de la Judicatura)

, del Foro de Abogados del Consejo de la Judicatura

### CLÁUSULA abogado_colegio (condición: la matrícula del abogado es de un Colegio de Abogados)

, del Colegio de Abogados de {{abogado_provincia}}

## SECCIÓN habilitantes

Para el otorgamiento del presente instrumento se observaron todos los preceptos legales del caso, determinándose que los habilitantes exhibidos en originales, copias certificadas y/o materializaciones que se agregan han sido debidamente convalidados en esta fecha. Quienes suscriben el presente instrumento, en atención a la Ley Orgánica de Protección de Datos Personales y a su Reglamento, dejan constancia de que han proporcionado en forma voluntaria su información personal, tanto a los empleados de esta Notaría como al Notario, para su uso, verificación, tratamiento, archivo y transferencia o comunicación a terceros, autorizando acceder a su información en las diferentes bases de datos públicas, con el fin de verificarla y dar el tratamiento que las leyes conexas obligan, entendiendo que todo este instrumento quedará archivado en el protocolo de esta Notaría; conociendo que, conforme con lo determinado en los artículos cuarenta y cuarenta y uno de la Ley Notarial, cualquier persona podrá solicitarla, estando obligado el Notario custodio a trasladar toda la información de este documento al testimonio que confiera.

## SECCIÓN cierre

[CLÁUSULA analfabeta][CLÁUSULA no_vidente_lectura][CLÁUSULA lectura_no_vidente][CLÁUSULA lectura_notario][CLÁUSULA lectura_comparecientes]; por lo tanto, lo suscriben y aprueban, firmándola de forma autógrafa conmigo, el Notario, en unidad de acto. Una vez cumplidas todas las formalidades, procedo a incorporar la matriz original de la presente escritura pública al protocolo a mi cargo, indexándola con el número generado por el Sistema Informático Notarial, de todo lo cual Doy fe.

### CLÁUSULA analfabeta (por compareciente; condición: el compareciente no sabe leer ni escribir)

Por cuanto el compareciente, {{cN.articulo}} {{cN.nombre_completo}}, no sabe leer y escribir, coloca al pie de la escritura la huella digital de su pulgar derecho. En aplicación de lo determinado en el artículo cuarenta y ocho de la Ley Notarial, presenta como persona de su confianza a {{cN.confianza_analfabeta}} para que firme en su lugar como testigo. 

### CLÁUSULA no_vidente_lectura (por compareciente; condición: el compareciente es no vidente)

Por cuanto el compareciente {{cN.articulo}} {{cN.nombre_completo}}, es no vidente, en aplicación de lo determinado en el artículo treinta y uno de la Ley Notarial, presenta como persona de su confianza a {{cN.confianza_no_vidente}}, quien realiza la primera lectura en voz alta de este instrumento. El suscrito Notario realiza la segunda lectura y explica su contenido. 

### CLÁUSULA lectura_no_vidente (condición: algún compareciente es no vidente)

Todos los comparecientes expresan su conformidad por estar elaborado de acuerdo con sus intereses y requerimientos

### CLÁUSULA lectura_notario (condición: ningún compareciente es no vidente, y alguno tiene discapacidad intelectual, 65 años o más, o no sabe leer ni escribir)

Su contenido completo fue íntegramente leído y explicado por mí el Notario, expresando los comparecientes su total conformidad por estar elaborado de acuerdo con sus intereses y requerimientos

### CLÁUSULA lectura_comparecientes (condición: no aplica ninguna de las dos anteriores)

Su contenido completo fue íntegramente leído por los comparecientes, quienes expresan su total conformidad por estar elaborado de acuerdo con sus intereses y requerimientos
