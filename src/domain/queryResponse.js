export const QUERY_RESPONSE_CODES = ["respond_preauth_query", "respond_claim_query", "resubmit_discharge_claim"];

export const REPROCESS_CODE = "submit_reprocess";

export const DOCUMENT_ACTION_CODES = [...QUERY_RESPONSE_CODES, REPROCESS_CODE];

export const carriesDocuments = (actionCode) => DOCUMENT_ACTION_CODES.includes(actionCode);

export const documentFromFile = ({ title, contentType, data }) => ({
  category: "attachment",
  code: "ATTACHMENT",
  name: title || "Supporting Document",
  content_type: contentType,
  attachment: { data, contentType, title: title || "Supporting Document" },
});

export const queriedLines = (lines) => {
  const asked = lines.filter((line) => /^queried$/i.test(line.adjudication?.status || ""));
  return asked.length ? asked : lines;
};

const RECEIPT = /^(:\s*)?(other\s+)?request acknowledged and accepted/i;

export const askedText = (reason) => {
  const pieces = reason?.trail?.length ? reason.trail.filter((piece) => piece.user !== "System").map((piece) => piece.text) : [reason?.text || reason?.raw];
  return pieces.filter((text) => text && !RECEIPT.test(text.trim())).join(" · ");
};

export const NO_FILES = { byCode: {}, extra: [] };

export const answerRows = (documents, files = NO_FILES) => [
  ...documents.filter((doc) => files.byCode[doc.code]).map((doc) => ({ ...doc, ...files.byCode[doc.code] })),
  ...files.extra.map((file) => ({ ...file, custom: true })),
];

export const lineDocuments = (lineCode, rows) =>
  (rows || [])
    .filter((row) => row.url || row.attachment)
    .map((row) => ({
      category: row.custom ? "attachment" : row.category,
      code: row.custom ? "ATTACHMENT" : row.code,
      name: row.name?.trim() || row.attachment?.title || "Supporting Document",
      content_type: row.content_type || row.attachment?.contentType,
      attachment: row.attachment,
      line_code: lineCode,
    }));

export const buildQueryResponseBody = ({ claim_id, cashless_case_id, answer, docs } = {}) => ({
  ...(cashless_case_id ? { cashless_case_id } : {}),
  ...(claim_id ? { claim_id } : {}),
  supporting_documents: docs ?? [],
  ...(answer
    ? {
        questionnaire_response: {
          status: "completed",
          item: [{ linkId: "query-1", answer: [{ valueString: answer }] }],
        },
      }
    : {}),
});

export const buildReprocessBody = ({ claim_id, answer, docs } = {}) => ({
  ...(claim_id ? { claim_id } : {}),
  supporting_documents: docs ?? [],
  ...(answer ? { description: answer } : {}),
});

export const buildActionBody = (actionCode, args) =>
  actionCode === REPROCESS_CODE ? buildReprocessBody(args) : buildQueryResponseBody(args);
