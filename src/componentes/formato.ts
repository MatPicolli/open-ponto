// Conversões de data/hora entre o banco e a tela.
// Banco: datas em texto ISO "AAAA-MM-DD" ou "AAAA-MM-DDTHH:MM:SS"; horas "HH:MM".
// Tela: "dd/mm/aaaa" e "hh:mm".

/** "2026-03-05T00:00:00" → "05/03/2026"; vazio/nulo → "". */
export function isoParaData(v: unknown): string {
  if (typeof v !== "string" || v.length < 10) return "";
  return `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}`;
}

/** "05/03/2026" → "2026-03-05T00:00:00" (formato que a migração usa); inválida → null. */
export function dataParaIso(d: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d.trim());
  if (!m) return null;
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(ano, mes - 1, dia);
  if (dt.getFullYear() !== ano || dt.getMonth() !== mes - 1 || dt.getDate() !== dia) return null;
  return `${m[3]}-${m[2]}-${m[1]}T00:00:00`;
}

/** Data de hoje em ISO (meia-noite). */
export function hojeIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:00:00`;
}

/** Agora em ISO com segundos (logs). */
export function agoraIso(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function horaValida(h: string): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(h);
  return !!m && Number(m[1]) < 24 && Number(m[2]) < 60;
}

/** Aplica máscara "99/99/9999" ou "99:99" enquanto o usuário digita (só dígitos contam). */
export function mascarar(valor: string, mascara: string): string {
  const digitos = valor.replace(/\D/g, "");
  let out = "";
  let i = 0;
  for (const c of mascara) {
    if (i >= digitos.length) break;
    if (c === "9") out += digitos[i++];
    else out += c;
  }
  return out;
}

/** Normaliza para comparação sem diferenciar maiúsculas/acentos e espaços nas pontas. */
export function normalizar(s: unknown): string {
  return String(s ?? "").trim().normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
