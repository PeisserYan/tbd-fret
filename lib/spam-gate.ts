// Version TypeScript (Next.js) du client de la passerelle anti-spam.
// À copier dans src/lib/spam-gate.ts (ou lib/spam-gate.ts). Logique identique
// à screen-client.js : c'est le SEUL fichier anti-spam à copier.
//
// Variables d'environnement du site (Vercel) :
//   SPAM_GATE_URL    ex. https://spam-gate-sable.vercel.app/api/screen
//   SPAM_GATE_TOKEN  même valeur que sur la passerelle
//   SPAM_GATE_SITE   clé du site dans sites.json (ex. "taverna")
//
// Fail-open : si la passerelle est absente, lente (> 6 s) ou en erreur, le
// message est livré. Un spam qui passe coûte moins cher qu'un client perdu.

export type ScreenVerdict = "livrer" | "etiqueter" | "quarantaine" | "rejeter";

export type ScreenInput = {
  email: string;
  fields: Record<string, unknown>;
  honeypot?: unknown;
  elapsedMs?: number;
};

const VERDICTS: ScreenVerdict[] = ["livrer", "etiqueter", "quarantaine", "rejeter"];

export async function screen({ email, fields, honeypot, elapsedMs }: ScreenInput): Promise<{ verdict: ScreenVerdict; raison?: string }> {
  const url = process.env.SPAM_GATE_URL;
  const token = process.env.SPAM_GATE_TOKEN;
  const site = process.env.SPAM_GATE_SITE;
  if (!url || !token || !site) {
    console.warn("[screen] passerelle non configurée, livraison");
    return { verdict: "livrer", raison: "non-configure" };
  }
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") clean[k] = String(v);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ site, email, fields: clean, honeypot, elapsedMs }),
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const out = (await res.json()) as { verdict?: string; raison?: string };
    if (!out.verdict || !VERDICTS.includes(out.verdict as ScreenVerdict)) throw new Error("réponse invalide");
    return { verdict: out.verdict as ScreenVerdict, raison: out.raison };
  } catch (err) {
    console.error("[screen] passerelle indisponible, livraison :", err instanceof Error ? err.message : err);
    return { verdict: "livrer", raison: "fail-open" };
  } finally {
    clearTimeout(timer);
  }
}

/** Préfixe d'objet à ajouter à l'e-mail envoyé au client. */
export function subjectPrefix(verdict: ScreenVerdict): string {
  return verdict === "etiqueter" ? "[Proposition commerciale] " : "";
}

/** Vrai si le message ne doit pas être transmis au client (faux succès). */
export function isBlocked(verdict: ScreenVerdict): boolean {
  return verdict === "quarantaine" || verdict === "rejeter";
}
