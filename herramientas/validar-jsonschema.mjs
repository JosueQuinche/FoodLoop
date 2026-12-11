/**
 * Validador del subconjunto de `$jsonSchema` que usan los validadores de
 * FoodLoop (backend/.../mongo/conexion.ts).
 *
 * Existe para que la base en memoria rechace un documento mal formado
 * igual que lo haría MongoDB con `validationAction: "error"`. Cubre las
 * palabras clave que el proyecto usa: bsonType, required, properties,
 * items, enum, minimum, maximum, exclusiveMinimum (booleana, estilo
 * MongoDB), minItems y pattern.
 */

const tipoBson = (v) => {
  if (v === null) return ["null"];
  if (v instanceof Date) return ["date"];
  if (Array.isArray(v)) return ["array"];
  if (v instanceof Uint8Array || v?._bsontype === "Binary") return ["binData"];
  switch (typeof v) {
    case "string": return ["string"];
    case "boolean": return ["bool"];
    case "number":
      // El controlador de Node guarda un entero de 32 bits como int y el
      // resto como double; ambos cuentan como número.
      return Number.isInteger(v) ? ["int", "long", "double", "decimal"] : ["double", "decimal"];
    case "object": return ["object"];
    default: return [typeof v];
  }
};

export function validar(esquema, valor, ruta = "") {
  const errores = [];
  const donde = ruta || "(documento)";
  if (esquema.bsonType) {
    const permitidos = [].concat(esquema.bsonType);
    if (!tipoBson(valor).some((t) => permitidos.includes(t)))
      errores.push(`${donde}: se esperaba ${permitidos.join("|")}`);
  }
  if (esquema.enum && !esquema.enum.includes(valor))
    errores.push(`${donde}: ${JSON.stringify(valor)} no está en ${JSON.stringify(esquema.enum)}`);
  if (typeof valor === "number") {
    if (esquema.minimum !== undefined) {
      const bajo = esquema.exclusiveMinimum ? valor <= esquema.minimum : valor < esquema.minimum;
      if (bajo) errores.push(`${donde}: ${valor} por debajo del mínimo ${esquema.minimum}`);
    }
    if (esquema.maximum !== undefined && valor > esquema.maximum)
      errores.push(`${donde}: ${valor} por encima del máximo ${esquema.maximum}`);
  }
  if (typeof valor === "string" && esquema.pattern && !new RegExp(esquema.pattern).test(valor))
    errores.push(`${donde}: no cumple el patrón ${esquema.pattern}`);
  if (Array.isArray(valor)) {
    if (esquema.minItems !== undefined && valor.length < esquema.minItems)
      errores.push(`${donde}: menos de ${esquema.minItems} elementos`);
    if (esquema.items)
      valor.forEach((v, i) => errores.push(...validar(esquema.items, v, `${ruta}[${i}]`)));
  }
  if (valor && typeof valor === "object" && !Array.isArray(valor) && !(valor instanceof Date)
      && !(valor instanceof Uint8Array)) {
    for (const c of esquema.required ?? [])
      if (valor[c] === undefined) errores.push(`${ruta ? ruta + "." : ""}${c}: obligatorio`);
    for (const [c, sub] of Object.entries(esquema.properties ?? {}))
      if (valor[c] !== undefined) errores.push(...validar(sub, valor[c], ruta ? `${ruta}.${c}` : c));
  }
  return errores;
}
