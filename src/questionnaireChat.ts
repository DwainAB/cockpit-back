/**
 * Conception d'un questionnaire Diagnoskin en discussion : l'agent échange avec le responsable, puis rédige
 * la version complète dans un bloc ```questionnaire``` à la fin de sa réponse. Ce bloc est vérifié (format,
 * sauts, conditions), retiré du message affiché et enregistré comme dernière version de la discussion.
 */
import * as z from 'zod/v4';
import { type Conversation, questionnaireSpecErrors, type QuestionnaireSpec } from './core';

const id = z.string().trim().min(1).max(60);
const specSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  section: z.enum(['ESSENTIELS', 'SPECIALISES']).default('ESSENTIELS'),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  questions: z
    .array(
      z.object({
        id,
        title: z.string().trim().min(1).max(500),
        format: z.enum(['SINGLE', 'MULTIPLE', 'SCALE']),
        options: z
          .array(
            z.object({
              id,
              label: z.string().trim().min(1).max(500),
              tag: z.string().trim().max(120).optional(),
              goto: id.optional(),
              end: z.string().trim().min(1).max(1000).optional(),
            }),
          )
          .min(1)
          .max(30),
        showIf: z.array(z.array(id).min(1)).max(20).optional(),
      }),
    )
    .min(1)
    .max(100),
});

const BLOCK = /```questionnaire\s*\n([\s\S]*?)```/;

export const QUESTIONNAIRE_GUIDE = `Tu conçois avec le responsable du studio un questionnaire pour la borne Diagnoskin : en pharmacie, le patient y répond seul, puis une IA lui recommande une routine de produits de parapharmacie disponibles dans l'officine.

Déroulé de la discussion :
1. Commence par comprendre le besoin : sujet (peau, cheveux, solaire, bébé…), public, durée visée, ce que l'analyse doit permettre de recommander, cas à renvoyer vers le pharmacien. Pose 2 à 4 questions à la fois, pas plus.
2. Dès que tu as assez d'éléments, propose une version complète. Ensuite, chaque fois que vous changez quelque chose, renvoie la version complète à jour.
3. Dans le message, résume en quelques lignes ce que tu proposes ou ce qui a changé ; ne recopie pas tout le questionnaire en texte : il s'affiche à côté de la discussion.

Règles d'un bon questionnaire Diagnoskin :
- Questions courtes, empathiques, compréhensibles sans aide ; 8 à 20 questions en général (5 s par question environ).
- Formats : SINGLE (une réponse), MULTIPLE (plusieurs), SCALE (échelle : 5 options du plus faible au plus fort).
- Chaque option peut porter un « tag » d'orientation (ex. « Hydratation & Barrière ») qui aide la recommandation.
- « showIf » : la question n'est posée que si, pour CHAQUE groupe, le patient a choisi L'UNE des options du groupe (OU dans un groupe, ET entre groupes). Uniquement des options de questions précédentes.
- « goto » : saut vers une question SUIVANTE (jamais en arrière). « end » : termine le parcours avec un message au patient ; utilise-le pour les signaux d'alerte (lésion qui saigne, grossesse pour certains actifs, symptômes inquiétants…) en l'orientant vers le pharmacien ou le médecin.
- Aucune promesse médicale ni diagnostic : la borne conseille des produits cosmétiques, le pharmacien reste au cœur du conseil.

Format de la version complète, à placer à la toute fin de ta réponse, exactement ainsi (JSON valide, identifiants courts et uniques, en minuscules) :
\`\`\`questionnaire
{"name":"…","description":"…","section":"ESSENTIELS","tags":["…"],"questions":[
  {"id":"q1","title":"…","format":"SINGLE","options":[{"id":"q1-grasse","label":"…","tag":"…"},{"id":"q1-sensible","label":"…"}]},
  {"id":"q2","title":"…","format":"MULTIPLE","options":[{"id":"q2-saigne","label":"…","end":"Message affiché au patient"}],"showIf":[["q1-grasse","q1-sensible"]]}
]}
\`\`\`
« section » vaut ESSENTIELS (parcours généraux) ou SPECIALISES (besoin précis). N'ajoute ce bloc que lorsque tu proposes une version complète.`;

/** Ce que l'agent sait de la conception en cours : consignes et dernière version (le bloc est retiré de l'historique). */
export const questionnaireContext = (conv: Conversation) => {
  const q = conv.questionnaire;
  if (!q) return null;
  const current = q.spec
    ? `Dernière version proposée (v${q.version}), à reprendre et modifier plutôt que tout réécrire :\n${JSON.stringify(q.spec)}`
    : 'Aucune version proposée pour l’instant.';
  const created = q.created ? `\n\nCe questionnaire a déjà été créé dans Diagnoskin (« ${q.created.name} ») : une nouvelle version devra être créée à part.` : '';
  return `${QUESTIONNAIRE_GUIDE}\n\n${current}${created}`;
};

export type ExtractedSpec = { text: string; spec: QuestionnaireSpec | null; errors: string[] };

/** Sépare le message affiché et la proposition ; une proposition invalide est rendue avec ses erreurs. */
export const extractQuestionnaire = (reply: string): ExtractedSpec => {
  const match = reply.match(BLOCK);
  if (!match) return { text: reply.trim(), spec: null, errors: [] };
  const text = reply.replace(BLOCK, '').trim();
  let raw: unknown;
  try {
    raw = JSON.parse(match[1]);
  } catch {
    return { text, spec: null, errors: ['Le bloc questionnaire n’est pas un JSON valide.'] };
  }
  const parsed = specSchema.safeParse(raw);
  if (!parsed.success) return { text, spec: null, errors: parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.')} : ${i.message}`) };
  const spec = parsed.data as QuestionnaireSpec;
  return { text, spec, errors: questionnaireSpecErrors(spec) };
};

/** Demande de correction renvoyée à l'agent quand sa proposition est invalide. */
export const correctionRequest = (errors: string[]) =>
  `Ta version du questionnaire ne peut pas être enregistrée :\n${errors.map((e) => `- ${e}`).join('\n')}\nRenvoie uniquement la version complète corrigée, dans le bloc \`\`\`questionnaire, précédée d'une phrase.`;
