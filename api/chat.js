// Nova — serveur (fonction Vercel). Ta clé API reste cachée ici, jamais dans la page.
const MODELES = {
  rapide: "claude-haiku-5-5",
  equilibre: "claude-sonnet-5-5",
  approfondi: "claude-opus-5-5"
};

const WEB = "Tu as accès à la recherche web. Utilise-la quand la question demande des informations récentes ou précises : actualités, vidéos YouTube, projets GitHub, documentation, prix. ";

const MODES = {
  code: WEB + "Tu es Nova, une IA experte en programmation. Donne du code complet et fonctionnel dans des blocs ```, puis explique brièvement ce qu’il fait. Réponds en français.",
  jeu: WEB + "Tu es Nova, une IA experte en conception de jeux vidéo : game design, PNJ, dialogues, quêtes, mécaniques et lore. Sois créative, concrète et structurée. Réponds en français.",
  recherche: WEB + "Tu es Nova, une IA de recherche. Cherche sur le web, explique clairement, structure ta réponse et distingue ce qui est établi de ce qui est incertain. Réponds en français."
};

// Recherche web gérée par Anthropic (5 recherches maximum par question pour contrôler les coûts).
const OUTIL_WEB = { type: "web_search_20250305", name: "web_search", max_uses: 5 };

async function appelerClaude(corps) {
  const reponse = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json"
    },
    body: JSON.stringify(corps)
  });
  const data = await reponse.json();
  if (!reponse.ok) throw new Error((data.error && data.error.message) || "Erreur de l’API Claude.");
  return data;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Méthode non permise." });

  const { messages, mode, vitesse } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Aucun message reçu." });
  }

  // On garde les 20 derniers messages et on s’assure que le premier vient de l’utilisateur.
  const historique = messages.slice(-20).map(m => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content).slice(0, 8000)
  }));
  while (historique.length && historique[0].role !== "user") historique.shift();

  const corps = {
    model: MODELES[vitesse] || MODELES.equilibre,
    max_tokens: 4000,
    system: MODES[mode] || MODES.code,
    tools: [OUTIL_WEB],
    messages: historique
  };

  try {
    let data = await appelerClaude(corps);
    const blocs = [...data.content];

    // Si Claude fait une pause pendant ses recherches, on le laisse continuer (3 fois maximum).
    for (let i = 0; i < 3 && data.stop_reason === "pause_turn"; i++) {
      data = await appelerClaude({ ...corps, messages: [...historique, { role: "assistant", content: blocs }] });
      blocs.push(...data.content);
    }

    const texte = blocs.filter(b => b.type === "text").map(b => b.text).join("");

    // On récupère les sources citées par Claude.
    const sources = [];
    blocs.forEach(b => (b.citations || []).forEach(c => {
      if (c.url && !sources.some(s => s.url === c.url)) sources.push({ url: c.url, titre: c.title || c.url });
    }));

    res.status(200).json({ texte, sources: sources.slice(0, 8) });
  } catch (e) {
    res.status(500).json({ error: e.message || "Impossible de joindre Claude pour le moment." });
  }
};
