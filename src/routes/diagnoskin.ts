import { Router } from 'express';
import { DomainError, markQuestionnaireCreated, openQuestionnaireConversation, PROJECT_IDS, questionnaireSpecErrors, questionnaireSpecToInput } from '../core';
import { diagnoskinCall } from '../diagnoskinAdmin';
import { handle, parse } from '../http';
import * as S from '../schemas';
import { store } from '../store';

/** Administration Diagnoskin : chaque route relaie l'API Diagnoskin avec le compte ADMIN du cockpit. */
export const diagnoskin = Router();

const query = (params: Record<string, string | undefined>) => {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => Boolean(e[1])));
  return q.size ? `?${q}` : '';
};
const pharmacy = (id: string) => `/admin/pharmacies/${encodeURIComponent(id)}`;
const questionnaire = (id: string) => `/questionnaires/${encodeURIComponent(id)}`;

/* Activité */

diagnoskin.get(
  '/activity/stats',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `/admin/activity/stats${query(parse(S.activityPeriodQuery, req.query))}`));
  }),
);

diagnoskin.get(
  '/activity/pharmacies',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `/admin/activity/pharmacies${query(parse(S.activityPeriodQuery, req.query))}`));
  }),
);

/* Pharmacies */

diagnoskin.get(
  '/pharmacies',
  handle(async (_req, res) => {
    res.json(await diagnoskinCall('GET', '/admin/pharmacies'));
  }),
);

diagnoskin.post(
  '/pharmacies',
  handle(async (req, res) => {
    res.status(201).json(await diagnoskinCall('POST', '/admin/pharmacies', parse(S.pharmacyBody, req.body)));
  }),
);

diagnoskin.get(
  '/pharmacies/:pharmacyId',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', pharmacy(req.params.pharmacyId)));
  }),
);

diagnoskin.put(
  '/pharmacies/:pharmacyId',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('PUT', pharmacy(req.params.pharmacyId), parse(S.pharmacyBody, req.body)));
  }),
);

diagnoskin.post(
  '/pharmacies/:pharmacyId/pharmacists',
  handle(async (req, res) => {
    res.status(201).json(await diagnoskinCall('POST', `${pharmacy(req.params.pharmacyId)}/pharmacists`, parse(S.pharmacistBody, req.body)));
  }),
);

diagnoskin.get(
  '/pharmacies/:pharmacyId/activity/:kind(stats|chart)',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `${pharmacy(req.params.pharmacyId)}/activity/${req.params.kind}${query(parse(S.activityPeriodQuery, req.query))}`));
  }),
);

/* Catalogue d'une pharmacie */

diagnoskin.get(
  '/pharmacies/:pharmacyId/products',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `${pharmacy(req.params.pharmacyId)}/products`));
  }),
);

diagnoskin.post(
  '/pharmacies/:pharmacyId/products',
  handle(async (req, res) => {
    res.status(201).json(await diagnoskinCall('POST', `${pharmacy(req.params.pharmacyId)}/products`, parse(S.pharmacyProductBody, req.body)));
  }),
);

diagnoskin.put(
  '/pharmacies/:pharmacyId/products/:productId',
  handle(async (req, res) => {
    const path = `${pharmacy(req.params.pharmacyId)}/products/${encodeURIComponent(req.params.productId)}`;
    res.json(await diagnoskinCall('PUT', path, parse(S.pharmacyProductBody, req.body)));
  }),
);

diagnoskin.delete(
  '/pharmacies/:pharmacyId/products/:productId',
  handle(async (req, res) => {
    await diagnoskinCall('DELETE', `${pharmacy(req.params.pharmacyId)}/products/${encodeURIComponent(req.params.productId)}`);
    res.status(204).end();
  }),
);

/** Marques et gammes partagées, pour l'autocomplétion des produits. */
diagnoskin.get(
  '/brands',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `/brands${query(parse(S.searchQuery, req.query))}`));
  }),
);

diagnoskin.get(
  '/brands/:brandId/ranges',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', `/brands/${encodeURIComponent(req.params.brandId)}/ranges${query(parse(S.searchQuery, req.query))}`));
  }),
);

/* Questionnaires */

diagnoskin.get(
  '/questionnaires',
  handle(async (_req, res) => {
    res.json(await diagnoskinCall('GET', '/questionnaires'));
  }),
);

diagnoskin.post(
  '/questionnaires',
  handle(async (req, res) => {
    res.status(201).json(await diagnoskinCall('POST', '/questionnaires', parse(S.questionnaireBody, req.body)));
  }),
);

diagnoskin.get(
  '/questionnaires/:id',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('GET', questionnaire(req.params.id)));
  }),
);

diagnoskin.put(
  '/questionnaires/:id',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('PUT', questionnaire(req.params.id), parse(S.questionnaireBody, req.body)));
  }),
);

diagnoskin.patch(
  '/questionnaires/:id/status',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('PATCH', `${questionnaire(req.params.id)}/status`, parse(S.questionnaireStatusBody, req.body)));
  }),
);

diagnoskin.delete(
  '/questionnaires/:id',
  handle(async (req, res) => {
    await diagnoskinCall('DELETE', questionnaire(req.params.id));
    res.status(204).end();
  }),
);

diagnoskin.post(
  '/questionnaires/:id/translations/regenerate',
  handle(async (req, res) => {
    res.json(await diagnoskinCall('POST', `${questionnaire(req.params.id)}/translations/regenerate`));
  }),
);

/* Conception d'un questionnaire en discussion avec un agent */

diagnoskin.post(
  '/questionnaire-conversations',
  handle((req, res) => {
    const { agentId } = parse(S.questionnaireConversationBody, req.body);
    res.status(201).json(store.mutate(({ db }) => openQuestionnaireConversation(db, PROJECT_IDS.diagnoskin, agentId)));
  }),
);

/** Crée dans Diagnoskin (inactif) la dernière version proposée dans la discussion. */
diagnoskin.post(
  '/questionnaire-conversations/:id/create',
  handle(async (req, res) => {
    const conv = store.snapshot.conversations.find((c) => c.id === req.params.id);
    const spec = conv?.questionnaire?.spec;
    if (!conv?.questionnaire) throw new DomainError('Discussion de questionnaire introuvable.', 404);
    if (!spec) throw new DomainError('L’agent n’a pas encore proposé de version complète.', 409);
    const errors = questionnaireSpecErrors(spec);
    if (errors.length) throw new DomainError(`Version incomplète : ${errors.join(' ; ')}`, 400);
    const created = await diagnoskinCall<{ id: string; name: string }>('POST', '/questionnaires', parse(S.questionnaireBody, questionnaireSpecToInput(spec)));
    store.mutate(({ db }) => markQuestionnaireCreated(db, conv.id, created));
    res.status(201).json(created);
  }),
);

/** Questionnaire créé depuis l'éditeur à partir de la proposition de la discussion. */
diagnoskin.post(
  '/questionnaire-conversations/:id/link',
  handle((req, res) => {
    const created = parse(S.questionnaireLinkBody, req.body);
    store.mutate(({ db }) => markQuestionnaireCreated(db, req.params.id, created));
    res.json(null);
  }),
);
