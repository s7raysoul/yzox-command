import { createServer, type Server } from "node:net";

// Un faux serveur d'envoi (SMTP) en mémoire, sur 127.0.0.1, pour les tests seulement : il reçoit ce que nodemailer enverrait
// à la boîte de l'entreprise et le garde tel quel (en-têtes, texte, HTML). Rien ne sort de la machine, aucun vrai serveur.
// Il accepte tout, sans identification ni chiffrement ; `refuser` : une adresse refusée au RCPT TO (550), comme un vrai serveur.

export type MessageRecu = { from: string; to: string[]; brut: string };
export type FauxSmtp = { port: number; recus: MessageRecu[]; fermer: () => Promise<void> };

export async function ouvrirFauxSmtp({ refuser = [] as string[] } = {}): Promise<FauxSmtp> {
  const recus: MessageRecu[] = [];
  const server: Server = createServer((socket) => {
    let tampon = "";
    let donnees: string | null = null;
    let from = "";
    let to: string[] = [];
    const dire = (ligne: string) => socket.write(`${ligne}\r\n`);
    dire("220 faux-smtp.invalid ESMTP");
    socket.on("data", (morceau) => {
      tampon += morceau.toString("utf8");
      for (;;) {
        if (donnees !== null) {
          const fin = tampon.indexOf("\r\n.\r\n");
          if (fin < 0) return;
          donnees += tampon.slice(0, fin);
          tampon = tampon.slice(fin + 5);
          recus.push({ from, to, brut: donnees.replace(/^\.\./gm, ".") });
          donnees = null;
          dire("250 2.0.0 Ok: gardé");
          continue;
        }
        const i = tampon.indexOf("\r\n");
        if (i < 0) return;
        const ligne = tampon.slice(0, i);
        tampon = tampon.slice(i + 2);
        const commande = ligne.slice(0, 4).toUpperCase();
        if (commande === "EHLO" || commande === "HELO") dire("250-faux-smtp.invalid\r\n250 8BITMIME");
        else if (commande === "MAIL") {
          from = /<([^>]*)>/.exec(ligne)?.[1] ?? "";
          to = [];
          dire("250 Ok");
        } else if (commande === "RCPT") {
          const adresse = /<([^>]*)>/.exec(ligne)?.[1] ?? "";
          if (refuser.includes(adresse)) dire("550 5.1.1 Adresse inconnue");
          else {
            to.push(adresse);
            dire("250 Ok");
          }
        } else if (commande === "DATA") {
          donnees = "";
          dire("354 Fin par <CRLF>.<CRLF>");
        } else if (commande === "QUIT") {
          dire("221 Au revoir");
          socket.end();
        } else if (commande === "RSET" || commande === "NOOP") dire("250 Ok");
        else dire("502 Commande inconnue");
      }
    });
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as { port: number }).port;
  return { port, recus, fermer: () => new Promise<void>((ok) => server.close(() => ok())) };
}
