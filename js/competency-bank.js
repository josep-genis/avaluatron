// Banc de competències compartit per tots els usuaris. Es defineix a data/competency-bank.json,
// que es pot editar a mà, i no es desa a les dades de l'usuari tret que l'usuari en modifiqui el contingut.
// Els identificadors han de ser estables: les dades dels usuaris hi fan referència.
const response = await fetch(new URL("../data/competency-bank.json", import.meta.url), { cache: "no-cache" });
if (!response.ok) throw new Error("No s'ha pogut carregar data/competency-bank.json.");
export const COMPETENCY_BANK = await response.json();

const clone = value => JSON.parse(JSON.stringify(value));

export function isBankCompetency(id) {
  return String(id || "").startsWith("bank-") || COMPETENCY_BANK.some(competency => competency.id === id);
}

export function getBankCompetency(id) {
  const competency = COMPETENCY_BANK.find(item => item.id === id);
  return competency ? clone(competency) : null;
}

export function isSharedBankCompetency(id) {
  return COMPETENCY_BANK.some(competency => competency.id === id);
}

export function bankCriterionIds(id) {
  const competency = COMPETENCY_BANK.find(item => item.id === id);
  return new Set((competency?.learningOutcomes || []).flatMap(outcome => (outcome.criteria || []).map(criterion => criterion.id)));
}

// Les propietats d'una competència del banc no es poden canviar. Només es
// conserven els criteris d'avaluació que l'usuari hi ha afegit.
export function constrainBankCompetency(competency) {
  const bank = getBankCompetency(competency?.id);
  if (!bank) return competency;
  const minimumIds = bankCriterionIds(bank.id);
  const extrasByOutcome = new Map();
  const orphanExtras = [];
  for (const outcome of competency.learningOutcomes || []) {
    const extras = (outcome.criteria || []).filter(criterion =>
      criterion?.id && !minimumIds.has(criterion.id) && String(criterion.text || "").trim()
    ).map(criterion => ({ id: criterion.id, text: String(criterion.text).trim() }));
    if (!extras.length) continue;
    if (bank.learningOutcomes.some(item => item.id === outcome.id)) extrasByOutcome.set(outcome.id, extras);
    else orphanExtras.push(...extras);
  }
  for (const outcome of bank.learningOutcomes) {
    outcome.criteria.push(...(extrasByOutcome.get(outcome.id) || []));
  }
  if (orphanExtras.length && bank.learningOutcomes.length) {
    bank.learningOutcomes[bank.learningOutcomes.length - 1].criteria.push(...orphanExtras);
  }
  return bank;
}

export function constrainBankCompetencies(competencies) {
  for (let index = 0; index < competencies.length; index++) {
    if (isSharedBankCompetency(competencies[index]?.id)) competencies[index] = constrainBankCompetency(competencies[index]);
  }
}

// Afegeix al llistat de l'usuari les competències del banc que encara no hi són.
export function mergeCompetencyBank(competencies) {
  const existing = new Set(competencies.map(competency => competency.id));
  for (const bankCompetency of COMPETENCY_BANK) {
    if (!existing.has(bankCompetency.id)) competencies.push(clone(bankCompetency));
  }
}

export function migrateLegacyTransversalCompetencies(value) {
  const legacyId = /^bank-(cpsaa|cd|ce|cc)-\d+$/;
  const mapId = id => {
    const match = typeof id === "string" ? id.match(legacyId) : null;
    return match ? `bank-${match[1]}` : id;
  };

  for (const activity of value.activities || []) {
    for (const criterion of activity.criteria || []) {
      if (criterion?.competencyId) criterion.competencyId = mapId(criterion.competencyId);
    }
    for (const evidence of [...(activity.evidences || []), ...(activity.questions || [])]) {
      if (!evidence.contributions || typeof evidence.contributions !== "object") continue;
      const contributions = new Map();
      for (const [id, weight] of Object.entries(evidence.contributions)) {
        const mappedId = mapId(id);
        const current = contributions.get(mappedId) || { total: 0, count: 0 };
        current.total += Number(weight);
        current.count += 1;
        contributions.set(mappedId, current);
      }
      // Consolidated competencies should not receive duplicate weight from their old entries.
      evidence.contributions = Object.fromEntries(
        [...contributions].map(([id, value]) => [id, value.count > 1 ? value.total / value.count : value.total])
      );
    }
  }

  for (const subject of value.subjects || []) {
    for (const level of subject.levels || []) {
      if (Array.isArray(level.competencyIds)) {
        level.competencyIds = [...new Set(level.competencyIds.map(mapId))];
      }
    }
  }

  // Keep saved legacy entries; they may contain user edits and now behave as custom competencies.
}

// Les competències de Tecnologia i Digitalització es van publicar amb un únic
// resultat provisional. Si la còpia desada encara és aquell esborrany, es
// substitueix pel banc complet, amb resultats, criteris i sabers.
export function upgradePlaceholderTechnologyCompetencies(competencies) {
  const normalize = text => String(text || "").replace(/[’']/g, "'").replace(/\s+/g, " ").trim();
  const criteriaTexts = competency => (competency.learningOutcomes || [])
    .flatMap(outcome => outcome.criteria || [])
    .map(criterion => normalize(criterion.text));

  for (let index = 0; index < competencies.length; index++) {
    const current = competencies[index];
    if (!/^bank-tid-\d+$/.test(current?.id || "")) continue;
    const bank = COMPETENCY_BANK.find(item => item.id === current.id);
    if (!bank) continue;
    const placeholder = current.learningOutcomes?.length === 1 && current.learningOutcomes[0]?.name === "Criteris d'avaluació";
    if (!placeholder || current.sabers?.length) continue;
    if (criteriaTexts(current).join("\n") === criteriaTexts(bank).join("\n")) competencies[index] = clone(bank);
  }
}

// Elimina del desat les competències del banc que l'usuari no ha modificat.
export function withoutUnmodifiedBank(value) {
  const unchanged = competency => {
    const original = COMPETENCY_BANK.find(item => item.id === competency.id);
    if (!original) return false;
    const normalizeType = item => ({
      ...item,
      competencyType: item.competencyType ||
        ((item.subjects || []).includes("Competències transversals") ? "transversal" : "specific"),
      sabers: item.sabers || []
    });
    return JSON.stringify(normalizeType(original)) === JSON.stringify(normalizeType(competency));
  };
  return { ...value, competencies: value.competencies.filter(competency => !unchanged(competency)) };
}
