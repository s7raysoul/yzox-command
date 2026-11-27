// L'empreinte md5 d'un fichier, calculée dans le navigateur avant tout envoi (le navigateur ne sait faire que sha-256) : c'est
// le nom du fichier dans le seau « achats » (<md5>.<extension>, imposé par ses règles) et l'empreinte que la base garde ; les
// documents déjà chargés ont tous une empreinte md5, si bien qu'une facture déjà déposée est reconnue sans rien envoyer.
// L'algorithme de la RFC 1321, sans dépendance ; module pur, comparé à node:crypto dans les tests.

const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

/** Le md5 d'un contenu, en hexadécimal minuscule (32 caractères). */
export function md5(octets: Uint8Array): string {
  const n = octets.length;
  // Le message complété : 0x80, des zéros, puis la longueur en bits sur 64 bits (petit-boutiste), à un multiple de 64 octets.
  const total = ((n + 9 + 63) >> 6) << 6;
  const bloc = new Uint8Array(total);
  bloc.set(octets);
  bloc[n] = 0x80;
  const vue = new DataView(bloc.buffer);
  vue.setUint32(total - 8, (n * 8) >>> 0, true);
  vue.setUint32(total - 4, Math.floor((n * 8) / 2 ** 32) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let debut = 0; debut < total; debut += 64) {
    for (let j = 0; j < 16; j++) m[j] = vue.getUint32(debut + j * 4, true);
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const x = (a + f + K[i] + m[g]) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + ((x << S[i]) | (x >>> (32 - S[i])))) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }
  const sortie = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => sortie.setUint32(i * 4, v, true));
  return Array.from(new Uint8Array(sortie.buffer), (o) => o.toString(16).padStart(2, "0")).join("");
}
