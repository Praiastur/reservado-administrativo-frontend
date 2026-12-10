import { api } from "./api";

function normalizeHolder(holder) {
  if (!holder) return null;

  return {
    associadoId: holder.associadoId ?? null,
    clienteId: holder.clienteId ?? null,
    nome: holder.nome?.trim() || "",
    documento: holder.documento?.trim() || "",
  };
}

function normalizeParticipant(participant = {}) {
  return {
    associadoId: participant.associadoId ?? null,
    clienteId: participant.clienteId ?? null,
    nome: participant.nome?.trim() || "",
    documento: participant.documento?.trim() || "",
    tipoParticipanteId: participant.tipoParticipanteId ?? null,
    tipoParticipanteCodigo:
      participant.tipoParticipanteCodigo?.trim() || "",
    tipoParticipanteNome:
      participant.tipoParticipanteNome?.trim() || "Participante",
    ehTitular:
      participant.ehTitular === true ||
      participant.tipoParticipanteCodigo?.toUpperCase() === "TITULAR",
    // Cadastro ativo na Omie. Inativo (não titular) não entra nas próximas
    // anuidades.
    clienteAtivo: participant.clienteAtivo !== false,
  };
}

function normalizeContract(contract = {}) {
  return {
    id: contract.id,
    numero: contract.numero ?? "",
    letra: contract.letra ?? null,
    ano: contract.ano ?? null,
    situacao: contract.situacao ?? "",
    ativo: contract.ativo !== false,
    anoReferenciaConsultado:
      contract.anoReferenciaConsultado ?? null,
    possuiAnuidade: contract.possuiAnuidade === true,
    titular: normalizeHolder(contract.titular),
  };
}

function normalizeAnnuality(annuality = {}) {
  return {
    id: annuality.id,
    anoReferencia: annuality.anoReferencia ?? null,
    valor: Number(annuality.valor ?? 0),
    dataVencimento: annuality.dataVencimento ?? null,
    dataPagamento: annuality.dataPagamento ?? null,
    situacao: annuality.situacao ?? "",
    possuiContaReceber: annuality.possuiContaReceber === true,
    criadoEm: annuality.criadoEm ?? null,
  };
}

function normalizeContractDetails(contract = {}) {
  const normalizedContract = normalizeContract(contract);
  const participants = Array.isArray(contract.participantes)
    ? contract.participantes.map(normalizeParticipant)
    : [];
  const holderParticipant = participants.find(
    (participant) => participant.ehTitular,
  );

  return {
    ...normalizedContract,
    titular:
      normalizedContract.titular ??
      (holderParticipant ? normalizeHolder(holderParticipant) : null),
    criadoEm: contract.criadoEm ?? null,
    atualizadoEm: contract.atualizadoEm ?? null,
    participantes: participants,
    anuidades: Array.isArray(contract.anuidades)
      ? contract.anuidades.map(normalizeAnnuality)
      : [],
  };
}

export const contractsService = {
  async list({
    numero = "",
    letra = "",
    anoContrato = "",
    anoReferencia = "",
    situacao = "",
    ativo,
    possuiAnuidade,
    numeroPagina = 1,
    tamanhoPagina = 20,
  } = {}) {
    const params = {
      numeroPagina,
      tamanhoPagina: Math.min(tamanhoPagina, 100),
    };

    if (numero.trim()) params.numero = numero.trim();
    if (letra.trim()) params.letra = letra.trim();
    if (anoContrato !== "") params.anoContrato = Number(anoContrato);
    if (anoReferencia !== "") {
      params.anoReferencia = Number(anoReferencia);
    }
    if (situacao.trim()) params.situacao = situacao.trim();
    if (typeof ativo === "boolean") params.ativo = ativo;
    if (typeof possuiAnuidade === "boolean") {
      params.possuiAnuidade = possuiAnuidade;
    }

    const response = await api.get("/contratos", { params });
    const payload = response.data ?? {};
    const rawItems = Array.isArray(payload)
      ? payload
      : payload.itens ?? payload.items ?? [];

    return {
      items: rawItems.map(normalizeContract),
      totalRegistros: payload.totalRegistros ?? rawItems.length,
      numeroPagina: payload.numeroPagina ?? numeroPagina,
      tamanhoPagina: payload.tamanhoPagina ?? tamanhoPagina,
      totalPaginas: payload.totalPaginas ?? 1,
      temPaginaAnterior:
        payload.temPaginaAnterior ?? numeroPagina > 1,
      temProximaPagina:
        payload.temProximaPagina ??
        numeroPagina < (payload.totalPaginas ?? 1),
    };
  },

  async getById(contractId) {
    const response = await api.get(`/contratos/${contractId}`);
    const payload = response.data?.dados ?? response.data;

    return payload ? normalizeContractDetails(payload) : null;
  },

  async swapHolder(contractId, novoTitularAssociadoId) {
    const response = await api.post(
      `/contratos/${contractId}/participantes/trocar-titular`,
      { novoTitularAssociadoId },
    );
    const payload = response.data?.dados ?? response.data ?? {};

    return {
      contratoId: payload.contratoId ?? Number(contractId),
      novoTitularAssociadoId:
        payload.novoTitularAssociadoId ?? novoTitularAssociadoId,
      associadoQueDeixouDeSerTitularId:
        payload.associadoQueDeixouDeSerTitularId ?? null,
      omieSincronizado: payload.omieSincronizado === true,
    };
  },

  async changeParticipantType(
    contractId,
    associadoId,
    novoTipoCodigo,
  ) {
    const response = await api.patch(
      `/contratos/${contractId}/participantes/${associadoId}/tipo`,
      { novoTipoCodigo },
    );
    const payload = response.data?.dados ?? response.data ?? {};

    return {
      contratoId: payload.contratoId ?? Number(contractId),
      associadoId: payload.associadoId ?? Number(associadoId),
      tipoAnteriorCodigo: payload.tipoAnteriorCodigo ?? "",
      novoTipoCodigo: payload.novoTipoCodigo ?? novoTipoCodigo,
      omieSincronizado: payload.omieSincronizado === true,
    };
  },

  // Inativa/reativa o cadastro do participante na Omie. Participante inativo
  // (não titular) deixa de entrar nas próximas anuidades.
  async setParticipantActive(contractId, associadoId, ativo) {
    const response = await api.patch(
      `/contratos/${contractId}/participantes/${associadoId}/situacao`,
      { ativo },
    );
    const payload = response.data?.dados ?? response.data ?? {};

    return {
      contratoId: payload.contratoId ?? Number(contractId),
      associadoId: payload.associadoId ?? Number(associadoId),
      ativo: payload.ativo ?? ativo,
      omieSincronizado: payload.omieSincronizado === true,
    };
  },

  // Busca de novo, na Omie, os dados de cada participante ativo deste
  // contrato (situação, características etc.) e regrava o que mudou —
  // usado quando alguém edita algo direto na Omie (ex.: characteristica
  // "Situacao") e precisa que isso reflita aqui sem esperar um novo import
  // geral. Chama o serviço de Importações por baixo dos panos.
  async sincronizarOmie(contractId) {
    const response = await api.post(
      `/contratos/${contractId}/sincronizar-omie`,
    );
    const payload = response.data?.dados ?? response.data ?? {};

    return {
      totalUsuarios: payload.totalUsuarios ?? 0,
      totalSincronizados: payload.totalSincronizados ?? 0,
    };
  },
};
