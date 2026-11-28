/**
 * Questionnaires Diagnoskin conçus en discussion : l'agent rédige un `QuestionnaireSpec` (identifiants lisibles),
 * vérifié ici puis converti au format de l'API Diagnoskin (sauts et conditions par position).
 */
import { dayjs, nowIso, uid } from './dates';
import { DomainError, type Db } from './domain';
import { paths } from './paths';
import type { Conversation, QuestionnaireSpec } from './types';

/** Problèmes bloquants d'une proposition, formulés pour être renvoyés à l'agent. */
export const questionnaireSpecErrors = (spec: QuestionnaireSpec) => {
  const errors: string[] = [];
  if (!spec.name?.trim()) errors.push('Le questionnaire n’a pas de nom.');
  if (!spec.questions?.length) errors.push('Le questionnaire n’a aucune question.');
  const questionIds = new Set<string>();
  const optionIds = new Map<string, number>();
  (spec.questions ?? []).forEach((q, i) => {
    const n = `Question ${i + 1} (${q.id})`;
    if (questionIds.has(q.id)) errors.push(`${n} : identifiant de question en double.`);
    questionIds.add(q.id);
    if (!q.title?.trim()) errors.push(`${n} : intitulé manquant.`);
    if (!q.options?.length) errors.push(`${n} : aucune option de réponse.`);
    for (const o of q.options ?? []) {
      if (optionIds.has(o.id) || questionIds.has(o.id)) errors.push(`${n} : identifiant d’option en double « ${o.id} ».`);
      optionIds.set(o.id, i);
      if (!o.label?.trim()) errors.push(`${n} : une option n’a pas de libellé.`);
      if (o.goto && o.end) errors.push(`${n}, option « ${o.label} » : choisir entre « goto » et « end ».`);
    }
  });
  (spec.questions ?? []).forEach((q, i) => {
    const n = `Question ${i + 1} (${q.id})`;
    for (const o of q.options ?? []) {
      if (!o.goto) continue;
      const target = spec.questions.findIndex((t) => t.id === o.goto);
      if (target === -1) errors.push(`${n}, option « ${o.label} » : saut vers une question inconnue « ${o.goto} ».`);
      else if (target <= i) errors.push(`${n}, option « ${o.label} » : un saut doit viser une question suivante.`);
    }
    for (const group of q.showIf ?? [])
      for (const id of group) {
        const owner = optionIds.get(id);
        if (owner === undefined) errors.push(`${n} : condition sur une option inconnue « ${id} ».`);
        else if (owner >= i) errors.push(`${n} : une condition doit porter sur une question précédente (« ${id} »).`);
      }
  });
  return errors;
};

/** Format attendu par l'API Diagnoskin (POST /questionnaires) ; la proposition doit être sans erreur. */
export const questionnaireSpecToInput = (spec: QuestionnaireSpec) => {
  const questionIndex = new Map(spec.questions.map((q, i) => [q.id, i]));
  const optionRef = new Map(spec.questions.flatMap((q, qi) => q.options.map((o, oi) => [o.id, { questionIndex: qi, optionIndex: oi }] as const)));
  return {
    name: spec.name.trim(),
    description: spec.description?.trim() || undefined,
    section: spec.section,
    // Créé inactif : on le relit et on l'active depuis la liste des questionnaires.
    isActive: false,
    tags: spec.tags ?? [],
    questions: spec.questions.map((q) => ({
      title: q.title.trim(),
      format: q.format,
      options: q.options.map((o) => ({
        label: o.label.trim(),
        tagLabel: o.tag?.trim() || undefined,
        jumpToQuestionIndex: o.goto ? (questionIndex.get(o.goto) ?? null) : null,
        endsQuestionnaire: Boolean(o.end),
        endsQuestionnaireMessage: o.end?.trim() || null,
        endsQuestionnaireIcon: o.end ? 'local_pharmacy' : null,
      })),
      requiredOptions: (q.showIf ?? [])
        .filter((g) => g.length)
        .flatMap((g, group) => g.flatMap((id) => (optionRef.has(id) ? [{ ...optionRef.get(id)!, group }] : []))),
    })),
  };
};

const QUESTIONNAIRE_SUGGESTIONS = ['Je veux un questionnaire sur la peau sensible', 'Quelles questions poserais-tu ?', 'Montre-moi la version complète'];

/** Nouvelle discussion de conception d'un questionnaire avec un agent du projet Diagnoskin. */
export const openQuestionnaireConversation = (db: Db, projectId: string, agentId: string): Conversation => {
  const agent = db.agents.find((a) => a.id === agentId);
  const project = db.projects.find((p) => p.id === projectId);
  if (!agent || !project) throw new DomainError('Agent ou projet introuvable.', 404);
  if (!project.modules.includes('diagnoskin')) throw new DomainError(`Le projet ${project.name} n’administre pas Diagnoskin.`, 409);
  const conv: Conversation = {
    id: uid('conv'),
    agentId: agent.id,
    projectId: project.id,
    title: `Nouveau questionnaire — ${dayjs().format('D MMM HH:mm')}`,
    messages: [
      {
        id: uid('msg'),
        from: 'system',
        text: `Conception d’un questionnaire Diagnoskin avec ${agent.name}. Décrivez le sujet : ${agent.name} pose ses questions, propose une version complète, puis l’ajuste avec vous. Le questionnaire apparaît à droite au fil de la discussion.`,
        date: nowIso(),
      },
    ],
    suggestions: QUESTIONNAIRE_SUGGESTIONS,
    questionnaire: { spec: null, version: 0 },
  };
  db.conversations.unshift(conv);
  return conv;
};

/** Nouvelle version proposée par l'agent ; le titre de la discussion suit le nom du questionnaire. */
export const setQuestionnaireSpec = (db: Db, conversationId: string, spec: QuestionnaireSpec) => {
  const conv = db.conversations.find((c) => c.id === conversationId);
  if (!conv?.questionnaire) return;
  conv.questionnaire = { ...conv.questionnaire, spec, version: conv.questionnaire.version + 1, updatedAt: nowIso() };
  conv.title = `Questionnaire — ${spec.name}`;
};

/** Questionnaire créé dans Diagnoskin depuis la discussion. */
export const markQuestionnaireCreated = (db: Db, conversationId: string, created: { id: string; name: string }) => {
  const conv = db.conversations.find((c) => c.id === conversationId);
  if (!conv?.questionnaire) throw new DomainError('Discussion de questionnaire introuvable.', 404);
  conv.questionnaire.created = { ...created, at: nowIso() };
  conv.messages.push({ id: uid('msg'), from: 'system', text: `Questionnaire « ${created.name} » créé dans Diagnoskin (inactif, à relire puis activer).`, date: nowIso() });
  db.activities.unshift({ id: uid('act'), date: nowIso(), type: 'task', actor: 'me', text: `a créé le questionnaire « ${created.name} » avec l’IA`, link: paths.questionnaire(created.id) });
};
