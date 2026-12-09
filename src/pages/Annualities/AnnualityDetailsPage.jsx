import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CalendarCheck2,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  FileText,
  Layers,
  LoaderCircle,
  MessageCircle,
  ReceiptText,
  RefreshCw,
  Trash2,
  WalletCards,
  XCircle,
} from "lucide-react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { Modal } from "../../components/ui/Modal";
import { useAuth } from "../../contexts/AuthContext";
import { annualitiesService } from "../../services/annualitiesService";
import { getApiErrorMessage } from "../../services/apiError";
import { receivablesService } from "../../services/receivablesService";
import { vencimentoPadraoISO } from "../../utils/vencimento";

const currencyFormatter = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

function formatDate(value, includeTime = false) {
  if (!value) return "Não informado";

  const normalizedValue =
    String(value).length === 10 ? `${value}T00:00:00` : value;
  const date = new Date(normalizedValue);

  if (Number.isNaN(date.getTime())) return "Não informado";

  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    ...(includeTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}

function formatCurrency(value) {
  return currencyFormatter.format(Number(value ?? 0));
}

// Mesmo helper da listagem/contratos: vencimento novo só a partir de amanhã
// (a API também valida).
function amanhaISO() {
  const amanha = new Date();
  amanha.setDate(amanha.getDate() + 1);
  return amanha.toISOString().slice(0, 10);
}

export function AnnualityDetailsPage() {
  const { annualityId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { hasPermission } = useAuth();
  const [annuality, setAnnuality] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [operationMessage, setOperationMessage] = useState("");
  const [showGenerateBoleto, setShowGenerateBoleto] = useState(false);
  const [isGeneratingBoleto, setIsGeneratingBoleto] = useState(false);
  const [generateBoletoError, setGenerateBoletoError] = useState("");
  const [generateBoletoDueDate, setGenerateBoletoDueDate] = useState("");
  const [sendingReceivableId, setSendingReceivableId] = useState(null);
  const [sendBoletoError, setSendBoletoError] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  // Conta a receber cujo boleto está sendo prorrogado (null = modal fechado).
  const [prorrogationTarget, setProrrogationTarget] = useState(null);
  const [prorrogationDate, setProrrogationDate] = useState("");
  const [prorrogationSend, setProrrogationSend] = useState(false);
  const [isProrrogating, setIsProrrogating] = useState(false);
  const [prorrogationError, setProrrogationError] = useState("");
  // Conta a receber cujo boleto está sendo cancelado (null = modal fechado).
  const [cancelTarget, setCancelTarget] = useState(null);
  const [isCancellingBoleto, setIsCancellingBoleto] = useState(false);
  const [cancelError, setCancelError] = useState("");
  // Conta a receber cujo lançamento na Omie está sendo excluído.
  const [excluirLancamentoTarget, setExcluirLancamentoTarget] =
    useState(null);
  const [isExcluindoLancamento, setIsExcluindoLancamento] = useState(false);
  const [excluirLancamentoError, setExcluirLancamentoError] = useState("");

  const canGenerateBoleto = hasPermission("ANUIDADES_CRIAR");
  const canProrrogateBoleto = hasPermission("ANUIDADES_EDITAR");
  // Mesma permissão usada em "gerar boleto" — disparar WhatsApp também é
  // uma ação de escrita (cria item no Bitrix e registra o envio).
  const canSendBoleto = hasPermission("ANUIDADES_CRIAR");
  const canDeleteAnuidade = hasPermission("ANUIDADES_EXCLUIR");
  // Restrita a poucas atendentes: cancelar boleto e excluir o lançamento na Omie.
  const canCancelBoleto = hasPermission("BOLETOS_CANCELAR_RESTRITO");

  useEffect(() => {
    let active = true;

    async function loadAnnuality() {
      setIsLoading(true);
      setLoadError("");

      try {
        const response = await annualitiesService.getById(annualityId);

        if (active) {
          setAnnuality(response?.id ? response : null);

          if (!response?.id) {
            setLoadError("A anuidade solicitada não foi encontrada.");
          }
        }
      } catch (error) {
        if (active) {
          setLoadError(
            getApiErrorMessage(
              error,
              "Não foi possível carregar os dados da anuidade.",
            ),
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    loadAnnuality();

    return () => {
      active = false;
    };
  }, [annualityId, reloadToken]);

  const receivableTotals = useMemo(() => {
    const receivables = annuality?.contasReceber ?? [];

    return receivables.reduce(
      (totals, receivable) => ({
        original: totals.original + receivable.valorOriginal,
        open: totals.open + receivable.valorAberto,
        paid: totals.paid + (receivable.pago ? 1 : 0),
      }),
      { original: 0, open: 0, paid: 0 },
    );
  }, [annuality]);

  // const boletoJaGerado = (annuality?.contasReceber ?? []).some(
  //   (receivable) => receivable.boletoGerado,
  // );
  //
  // Numa cobrança agrupada (boleto único de vários anos) a conta ligada à
  // anuidade não tem boleto — ele está na conta agrupada. Sem considerar
  // isso, o botão "Gerar boleto" aparecia pra uma anuidade já cobrada.
  const cobrancaAgrupada = annuality?.cobrancaAgrupada ?? null;
  const boletoJaGerado =
    (annuality?.contasReceber ?? []).some(
      (receivable) => receivable.boletoGerado,
    ) || cobrancaAgrupada !== null;
  // O banco impede fisicamente excluir uma anuidade que já tenha conta a
  // receber vinculada (FK Restrict) — então a exclusão só é oferecida
  // enquanto não existir nenhuma, não só quando falta o boleto.
  const podeExcluirAnuidade =
    (annuality?.contasReceber?.length ?? 0) === 0;

  function closeGenerateBoleto() {
    if (isGeneratingBoleto) return;
    setShowGenerateBoleto(false);
    setGenerateBoletoError("");
  }

  function openGenerateBoleto() {
    setGenerateBoletoError("");
    setGenerateBoletoDueDate(vencimentoPadraoISO());
    setShowGenerateBoleto(true);
  }

  async function handleGenerateBoleto() {
    if (!annuality?.id) return;

    if (!generateBoletoDueDate) {
      setGenerateBoletoError("Informe a data de vencimento do boleto.");
      return;
    }

    setIsGeneratingBoleto(true);
    setGenerateBoletoError("");
    setOperationMessage("");

    try {
      const result = await annualitiesService.gerarBoleto(
        annuality.id,
        generateBoletoDueDate,
      );

      const gerado = result.numeroBoleto
        ? `Boleto ${result.numeroBoleto} gerado com sucesso.`
        : "Boleto gerado com sucesso.";

      setOperationMessage(
        result.whatsappEnviado
          ? gerado
          : `${gerado} Atenção: o WhatsApp não foi enviado` +
              `${result.erroEnvioWhatsapp ? ` (${result.erroEnvioWhatsapp})` : ""}` +
              ' — use "Enviar boleto" para reenviar.',
      );
      setShowGenerateBoleto(false);
      setReloadToken((current) => current + 1);
    } catch (error) {
      setGenerateBoletoError(
        getApiErrorMessage(
          error,
          "Não foi possível gerar o boleto desta anuidade.",
        ),
      );
    } finally {
      setIsGeneratingBoleto(false);
    }
  }

  async function handleSendBoleto(receivableId) {
    setSendingReceivableId(receivableId);
    setSendBoletoError("");
    setOperationMessage("");

    try {
      await annualitiesService.enviarBoleto(receivableId);

      setOperationMessage(
        "Boleto enviado pelo WhatsApp (via Bitrix) com sucesso.",
      );
      setReloadToken((current) => current + 1);
    } catch (error) {
      setSendBoletoError(
        getApiErrorMessage(
          error,
          "Não foi possível enviar o boleto pelo WhatsApp.",
        ),
      );
    } finally {
      setSendingReceivableId(null);
    }
  }

  function openProrrogation(receivable) {
    setProrrogationTarget(receivable);
    setProrrogationDate("");
    setProrrogationSend(false);
    setProrrogationError("");
  }

  function closeProrrogation() {
    if (isProrrogating) return;
    setProrrogationTarget(null);
    setProrrogationError("");
  }

  async function handleProrrogation() {
    if (!prorrogationTarget?.id) return;

    if (!prorrogationDate) {
      setProrrogationError("Informe a nova data de vencimento.");
      return;
    }

    setIsProrrogating(true);
    setProrrogationError("");
    setOperationMessage("");
    setSendBoletoError("");

    try {
      const result = await annualitiesService.prorrogarBoleto(
        prorrogationTarget.id,
        {
          novaDataVencimento: prorrogationDate,
          enviarAoCliente: prorrogationSend,
        },
      );

      const novaData = formatDate(result.novaDataVencimento);
      const acao = result.boletoGeradoNaOmie
        ? `Não havia boleto na Omie para esta conta; foi gerado um boleto novo com vencimento em ${novaData}`
        : `Boleto prorrogado para ${novaData}`;

      setOperationMessage(
        result.envioSolicitado && result.enviado
          ? `${acao} e enviado ao cliente.`
          : `${acao}.`,
      );

      // A prorrogação vale mesmo se o envio falhar — o erro aparece à parte
      // e dá pra reenviar pelo botão "Reenviar".
      if (result.envioSolicitado && !result.enviado) {
        setSendBoletoError(
          `O boleto foi prorrogado, mas não foi enviado ao cliente. ${result.erroEnvio ?? ""}`.trim(),
        );
      }

      setProrrogationTarget(null);
      setReloadToken((current) => current + 1);
    } catch (error) {
      setProrrogationError(
        getApiErrorMessage(
          error,
          "Não foi possível prorrogar o boleto.",
        ),
      );
    } finally {
      setIsProrrogating(false);
    }
  }

  function closeDeleteModal() {
    if (isDeleting) return;
    setShowDeleteModal(false);
    setDeleteError("");
  }

  async function handleDeleteAnuidade() {
    if (!annuality?.id) return;

    setIsDeleting(true);
    setDeleteError("");

    try {
      await annualitiesService.excluir(annuality.id);
      // A anuidade deixou de existir — não tem como continuar nesta
      // página, volta pra listagem.
      navigate("/anuidades", {
        replace: true,
        state: {
          flashMessage: `Anuidade #${annuality.id} excluída com sucesso.`,
        },
      });
    } catch (error) {
      setDeleteError(
        getApiErrorMessage(
          error,
          "Não foi possível excluir esta anuidade.",
        ),
      );
      setIsDeleting(false);
    }
  }

  function closeCancelBoleto() {
    if (isCancellingBoleto) return;
    setCancelTarget(null);
    setCancelError("");
  }

  async function handleCancelBoleto() {
    if (!cancelTarget?.id || !cancelTarget?.boletoAtivoId) return;

    setIsCancellingBoleto(true);
    setCancelError("");
    setOperationMessage("");

    try {
      const result = await receivablesService.cancelBoleto(
        cancelTarget.id,
        cancelTarget.boletoAtivoId,
      );

      setOperationMessage(
        result.jaEstavaCancelado
          ? "Este boleto já estava cancelado. Os dados foram atualizados."
          : "Boleto cancelado com sucesso na Omie e no Reservado.",
      );
      setCancelTarget(null);
      setReloadToken((current) => current + 1);
    } catch (error) {
      setCancelError(
        getApiErrorMessage(
          error,
          "Não foi possível cancelar o boleto. Nenhuma alteração local foi confirmada.",
        ),
      );
    } finally {
      setIsCancellingBoleto(false);
    }
  }

  function closeExcluirLancamento() {
    if (isExcluindoLancamento) return;
    setExcluirLancamentoTarget(null);
    setExcluirLancamentoError("");
  }

  async function handleExcluirLancamento() {
    if (!excluirLancamentoTarget?.id) return;

    setIsExcluindoLancamento(true);
    setExcluirLancamentoError("");
    setOperationMessage("");

    try {
      await receivablesService.excluirLancamentoOmie(
        excluirLancamentoTarget.id,
      );

      setOperationMessage("Lançamento excluído com sucesso na Omie.");
      setExcluirLancamentoTarget(null);
      setReloadToken((current) => current + 1);
    } catch (error) {
      setExcluirLancamentoError(
        getApiErrorMessage(
          error,
          "Não foi possível excluir o lançamento na Omie.",
        ),
      );
    } finally {
      setIsExcluindoLancamento(false);
    }
  }

  if (isLoading) return <DetailsSkeleton />;

  if (loadError || !annuality) {
    return (
      <div className="space-y-5">
        <BackLink />
        <section className="rounded-3xl border border-red-200 bg-white p-8 text-center shadow-[0_12px_40px_rgba(56,32,65,0.06)]">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <AlertTriangle size={28} />
          </div>
          <h2 className="mt-5 text-xl font-bold text-[#342b37]">
            Não foi possível abrir a anuidade
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-[#817688]">
            {loadError}
          </p>
          <button
            type="button"
            onClick={() => setReloadToken((current) => current + 1)}
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#432059] px-5 text-sm font-bold text-white transition hover:bg-[#341366]"
          >
            <RefreshCw size={18} />
            Tentar novamente
          </button>
        </section>
      </div>
    );
  }

  const contractNumber = [
    annuality.contrato.numero,
    annuality.contrato.letra,
  ]
    .filter(Boolean)
    .join(" / ");

  return (
    <div className="space-y-6">
      <BackLink />

      <section className="relative overflow-hidden rounded-3xl bg-[#432059] p-6 text-white shadow-[0_18px_50px_rgba(67,32,89,0.18)] sm:p-8">
        <div className="absolute -right-20 -top-28 h-72 w-72 rounded-full border-[45px] border-white/[0.04]" />
        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="flex min-w-0 items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/12 ring-1 ring-white/20">
              <ReceiptText size={27} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.13em] text-white/75">
                  Anuidade #{annuality.id}
                </span>
                <SituationBadge value={annuality.situacao} dark />
                {cobrancaAgrupada && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-bold text-white/85">
                    <Layers size={13} />
                    Boleto agrupado
                  </span>
                )}
              </div>
              <h2 className="mt-4 text-3xl font-bold tracking-[-0.035em] sm:text-4xl">
                {annuality.anoReferencia ?? "Ano não informado"}
              </h2>
              <p className="mt-2 text-sm text-white/65">
                Contrato {contractNumber || `#${annuality.contratoId}`}
              </p>
            </div>
          </div>
          <div className="flex w-fit shrink-0 flex-wrap items-center gap-3">
            {canGenerateBoleto && !boletoJaGerado && (
              <button
                type="button"
                onClick={openGenerateBoleto}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/15"
              >
                <Banknote size={17} />
                Gerar boleto
              </button>
            )}
            {canDeleteAnuidade && podeExcluirAnuidade && (
              <button
                type="button"
                onClick={() => setShowDeleteModal(true)}
                className="inline-flex h-11 items-center gap-2 rounded-xl border border-red-300/40 bg-red-500/15 px-4 text-sm font-bold text-white transition hover:bg-red-500/25"
              >
                <Trash2 size={17} />
                Excluir anuidade
              </button>
            )}
            <button
              type="button"
              onClick={() => setReloadToken((current) => current + 1)}
              className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm font-bold text-white transition hover:bg-white/15"
            >
              <RefreshCw size={17} />
              Atualizar
            </button>
          </div>
        </div>
      </section>

      {operationMessage && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-800"
        >
          <CheckCircle2 size={20} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">Operação concluída</p>
            <p className="mt-1 text-sm leading-6">{operationMessage}</p>
          </div>
          <button
            type="button"
            onClick={() => setOperationMessage("")}
            className="shrink-0 rounded-lg p-1 transition hover:bg-emerald-100"
            aria-label="Fechar mensagem"
          >
            <XCircle size={18} />
          </button>
        </div>
      )}

      {sendBoletoError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-red-700"
        >
          <AlertTriangle size={20} className="mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold">
              Não foi possível enviar o boleto pelo WhatsApp
            </p>
            <p className="mt-1 text-sm leading-6">{sendBoletoError}</p>
          </div>
          <button
            type="button"
            onClick={() => setSendBoletoError("")}
            className="shrink-0 rounded-lg p-1 transition hover:bg-red-100"
            aria-label="Fechar mensagem"
          >
            <XCircle size={18} />
          </button>
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <InformationCard
          icon={CircleDollarSign}
          label="Valor da anuidade"
          value={formatCurrency(annuality.valor)}
        />
        <InformationCard
          icon={CalendarDays}
          label="Vencimento"
          value={formatDate(annuality.dataVencimento)}
        />
        <InformationCard
          icon={CalendarCheck2}
          label="Pagamento"
          value={formatDate(annuality.dataPagamento)}
        />
        <InformationCard
          icon={WalletCards}
          label="Contas a receber"
          value={annuality.contasReceber.length}
        />
      </section>

      <ContractSection
        contract={annuality.contrato}
        fallbackId={annuality.contratoId}
      />

      {cobrancaAgrupada && (
        <GroupedChargeSection
          charge={cobrancaAgrupada}
          currentAnnualityId={annuality.id}
          canSendBoleto={canSendBoleto}
          sendingReceivableId={sendingReceivableId}
          onSendBoleto={handleSendBoleto}
          canProrrogateBoleto={canProrrogateBoleto}
          onProrrogateBoleto={openProrrogation}
          canCancelBoleto={canCancelBoleto}
          onCancelBoleto={setCancelTarget}
          onExcluirLancamento={setExcluirLancamentoTarget}
          linkState={location.state}
        />
      )}

      <ReceivablesSection
        receivables={annuality.contasReceber}
        totals={receivableTotals}
        canSendBoleto={canSendBoleto}
        sendingReceivableId={sendingReceivableId}
        onSendBoleto={handleSendBoleto}
        canProrrogateBoleto={canProrrogateBoleto}
        onProrrogateBoleto={openProrrogation}
        canCancelBoleto={canCancelBoleto}
        onCancelBoleto={setCancelTarget}
        onExcluirLancamento={setExcluirLancamentoTarget}
        isGrouped={cobrancaAgrupada !== null}
      />

      <section className="rounded-2xl border border-[#e7e1e9] bg-white p-5 shadow-[0_8px_30px_rgba(56,32,65,0.04)] sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Information
            label="Criada em"
            value={formatDate(annuality.criadoEm, true)}
          />
          <Information
            label="Última atualização"
            value={formatDate(annuality.atualizadoEm, true)}
          />
        </div>
        <p className="mt-4 text-xs leading-5 text-[#918794]">
          Esta página é somente para consulta e utiliza os dados fornecidos
          pela API Financeiro.
        </p>
      </section>

      <Modal
        open={showGenerateBoleto}
        onClose={closeGenerateBoleto}
        title="Gerar boleto"
        description="Gera um boleto na Omie para esta anuidade."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5 px-5 py-6 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Information label="Anuidade" value={`#${annuality.id}`} />
            <Information
              label="Valor"
              value={formatCurrency(annuality.valor)}
            />
          </div>

          <div>
            <label
              htmlFor="generate-boleto-due-date"
              className="text-xs font-bold uppercase tracking-[0.12em] text-[#988e9c]"
            >
              Vencimento do boleto
            </label>
            <input
              id="generate-boleto-due-date"
              type="date"
              value={generateBoletoDueDate}
              onChange={(event) => setGenerateBoletoDueDate(event.target.value)}
              min={amanhaISO()}
              disabled={isGeneratingBoleto}
              className="mt-2 h-11 w-full rounded-xl border border-[#dad3dd] bg-white px-3 text-sm text-[#554b59] outline-none transition focus:border-[#432059] disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p className="mt-1.5 text-xs text-[#988e9c]">
              Vira o vencimento desta anuidade. Padrão: 15/12.
            </p>
          </div>

          {generateBoletoError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
            >
              <XCircle size={19} className="mt-0.5 shrink-0" />
              <p className="text-sm leading-6">{generateBoletoError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#eee9f0] bg-[#fcfafc] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={closeGenerateBoleto}
            disabled={isGeneratingBoleto}
            className="h-11 rounded-xl border border-[#dad3dd] px-5 text-sm font-bold text-[#675d6b] transition hover:border-[#bfaec6] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={handleGenerateBoleto}
            disabled={isGeneratingBoleto}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#432059] px-5 text-sm font-bold text-white transition hover:bg-[#341366] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isGeneratingBoleto ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Gerando...
              </>
            ) : (
              <>
                <Banknote size={17} />
                Gerar boleto
              </>
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={prorrogationTarget !== null}
        onClose={closeProrrogation}
        title="Prorrogar boleto"
        description="Muda o vencimento do boleto na Omie. O código de barras e o link mudam junto; o valor continua o mesmo."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5 px-5 py-6 sm:px-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <Information
              label="Documento"
              value={
                prorrogationTarget?.numeroDocumento ||
                `#${prorrogationTarget?.id ?? ""}`
              }
            />
            <Information
              label="Vencimento atual"
              value={formatDate(prorrogationTarget?.dataVencimento)}
            />
          </div>

          <div>
            <label
              htmlFor="prorrogation-due-date"
              className="text-xs font-bold uppercase tracking-[0.12em] text-[#988e9c]"
            >
              Novo vencimento
            </label>
            <input
              id="prorrogation-due-date"
              type="date"
              value={prorrogationDate}
              onChange={(event) => setProrrogationDate(event.target.value)}
              min={amanhaISO()}
              disabled={isProrrogating}
              className="mt-2 h-11 w-full rounded-xl border border-[#dad3dd] bg-white px-3 text-sm text-[#554b59] outline-none transition focus:border-[#432059] disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[#e7e1e9] bg-white p-4">
            <input
              type="checkbox"
              checked={prorrogationSend}
              onChange={(event) => setProrrogationSend(event.target.checked)}
              disabled={isProrrogating}
              className="mt-1 h-4 w-4 shrink-0 accent-[#432059]"
            />
            <span>
              <span className="block font-bold text-[#3d3340]">
                Enviar o boleto novo ao cliente
              </span>
              <span className="mt-1 block text-sm leading-6 text-[#8a808e]">
                Manda pelo WhatsApp e por e-mail logo depois de prorrogar. Se o
                envio falhar, a prorrogação continua valendo e dá pra reenviar
                depois.
              </span>
            </span>
          </label>

          {prorrogationError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
            >
              <XCircle size={19} className="mt-0.5 shrink-0" />
              <p className="text-sm leading-6">{prorrogationError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#eee9f0] bg-[#fcfafc] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={closeProrrogation}
            disabled={isProrrogating}
            className="h-11 rounded-xl border border-[#dad3dd] px-5 text-sm font-bold text-[#675d6b] transition hover:border-[#bfaec6] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={handleProrrogation}
            disabled={isProrrogating || !prorrogationDate}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#432059] px-5 text-sm font-bold text-white transition hover:bg-[#341366] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isProrrogating ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Prorrogando...
              </>
            ) : (
              <>
                <CalendarClock size={17} />
                Prorrogar boleto
              </>
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={showDeleteModal}
        onClose={closeDeleteModal}
        title="Excluir anuidade"
        description="Essa ação apaga a anuidade de vez do banco de dados — não é um cancelamento, não tem como desfazer."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5 px-5 py-6 sm:px-6">
          <div className="flex items-start gap-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900">
            <AlertTriangle size={22} className="mt-0.5 shrink-0" />
            <p className="text-sm leading-6 text-red-800">
              Confirma a exclusão física da{" "}
              <span className="font-bold">
                anuidade #{annuality.id} ({annuality.anoReferencia})
              </span>
              ? Use isso só quando ela foi gerada com valor/data errados e
              ainda não tem conta a receber nem boleto.
            </p>
          </div>

          {deleteError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
            >
              <XCircle size={19} className="mt-0.5 shrink-0" />
              <p className="text-sm leading-6">{deleteError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#eee9f0] bg-[#fcfafc] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={closeDeleteModal}
            disabled={isDeleting}
            className="h-11 rounded-xl border border-[#dad3dd] px-5 text-sm font-bold text-[#675d6b] transition hover:border-[#bfaec6] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={handleDeleteAnuidade}
            disabled={isDeleting}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDeleting ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Excluindo...
              </>
            ) : (
              <>
                <Trash2 size={17} />
                Excluir de vez
              </>
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={cancelTarget !== null}
        onClose={closeCancelBoleto}
        title="Cancelar boleto"
        description="Confirme o cancelamento deste boleto integrado à Omie."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5 px-5 py-6 sm:px-6">
          <div className="flex items-start gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
            <AlertTriangle size={22} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-bold">Confira antes de continuar</p>
              <p className="mt-1 text-sm leading-6 text-amber-800">
                O sistema tentará cancelar primeiro na Omie. O boleto só será
                marcado como cancelado no Reservado se a Omie confirmar a
                operação.
              </p>
            </div>
          </div>

          <Information
            label="Documento"
            value={
              cancelTarget?.numeroDocumento || `#${cancelTarget?.id ?? ""}`
            }
          />

          {cancelError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
            >
              <XCircle size={19} className="mt-0.5 shrink-0" />
              <p className="text-sm leading-6">{cancelError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#eee9f0] bg-[#fcfafc] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={closeCancelBoleto}
            disabled={isCancellingBoleto}
            className="h-11 rounded-xl border border-[#dad3dd] px-5 text-sm font-bold text-[#675d6b] transition hover:border-[#bfaec6] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={handleCancelBoleto}
            disabled={isCancellingBoleto}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isCancellingBoleto ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Cancelando...
              </>
            ) : (
              <>
                <Trash2 size={17} />
                Confirmar cancelamento
              </>
            )}
          </button>
        </div>
      </Modal>

      <Modal
        open={excluirLancamentoTarget !== null}
        onClose={closeExcluirLancamento}
        title="Excluir lançamento na Omie"
        description="Remove definitivamente o lançamento financeiro desta conta na Omie."
        maxWidth="max-w-lg"
      >
        <div className="space-y-5 px-5 py-6 sm:px-6">
          <div className="flex items-start gap-4 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-900">
            <AlertTriangle size={22} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-bold">Esta ação não pode ser desfeita</p>
              <p className="mt-1 text-sm leading-6 text-red-800">
                O lançamento será excluído na Omie, não apenas cancelado. A
                conta a receber ficará marcada como cancelada no Reservado.
              </p>
            </div>
          </div>

          <Information
            label="Documento"
            value={
              excluirLancamentoTarget?.numeroDocumento ||
              `#${excluirLancamentoTarget?.id ?? ""}`
            }
          />

          {excluirLancamentoError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-700"
            >
              <XCircle size={19} className="mt-0.5 shrink-0" />
              <p className="text-sm leading-6">{excluirLancamentoError}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 border-t border-[#eee9f0] bg-[#fcfafc] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            onClick={closeExcluirLancamento}
            disabled={isExcluindoLancamento}
            className="h-11 rounded-xl border border-[#dad3dd] px-5 text-sm font-bold text-[#675d6b] transition hover:border-[#bfaec6] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Voltar
          </button>
          <button
            type="button"
            onClick={handleExcluirLancamento}
            disabled={isExcluindoLancamento}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isExcluindoLancamento ? (
              <>
                <LoaderCircle size={18} className="animate-spin" />
                Excluindo...
              </>
            ) : (
              <>
                <Trash2 size={17} />
                Confirmar exclusão
              </>
            )}
          </button>
        </div>
      </Modal>
    </div>
  );
}

function BackLink() {
  // A listagem manda os filtros aplicados no state ao abrir os detalhes —
  // devolvemos a pessoa pra mesma busca em vez de uma lista zerada.
  const location = useLocation();
  const listSearch = location.state?.listSearch ?? "";

  return (
    <Link
      to={`/anuidades${listSearch}`}
      className="inline-flex items-center gap-2 text-sm font-bold text-[#5d276d] transition hover:text-[#341366]"
    >
      <ArrowLeft size={18} />
      Voltar para anuidades
    </Link>
  );
}

function InformationCard({ icon: Icon, label, value }) {
  return (
    <article className="rounded-2xl border border-[#e7e1e9] bg-white p-5 shadow-[0_8px_30px_rgba(56,32,65,0.04)]">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0e8f3] text-[#5d276d]">
        <Icon size={19} />
      </div>
      <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.13em] text-[#958a99]">
        {label}
      </p>
      <p className="mt-2 text-xl font-bold leading-6 text-[#3a303d]">
        {value}
      </p>
    </article>
  );
}

function ContractSection({ contract, fallbackId }) {
  const contractId = contract.id ?? fallbackId;
  const contractNumber = [contract.numero, contract.letra]
    .filter(Boolean)
    .join(" / ");

  return (
    <section className="rounded-2xl border border-[#e7e1e9] bg-white p-5 shadow-[0_8px_30px_rgba(56,32,65,0.04)] sm:p-6">
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0e8f3] text-[#5d276d]">
            <FileText size={19} />
          </div>
          <div>
            <h3 className="font-bold text-[#342b37]">Contrato vinculado</h3>
            <p className="mt-1 text-xs leading-5 text-[#8a808e]">
              Origem contratual desta anuidade.
            </p>
          </div>
        </div>
        {contractId && (
          <Link
            to={`/contratos/${contractId}`}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[#dcd4df] px-4 text-sm font-bold text-[#5d276d] transition hover:border-[#432059] hover:bg-[#f8f4fa]"
          >
            <FileText size={17} />
            Abrir contrato
          </Link>
        )}
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Information label="Contrato" value={contractNumber || `#${contractId}`} />
        <Information label="Ano" value={contract.ano ?? "Não informado"} />
        <Information label="Situação" value={contract.situacao || "Não informada"} />
        <Information label="Status do cadastro" value={contract.ativo ? "Ativo" : "Inativo"} />
      </div>
    </section>
  );
}

// Cobrança agrupada: é aqui que ficam o boleto, o envio e a situação de
// pagamento de verdade — a conta individual listada em "Contas a receber"
// existe só localmente pra registrar a parte deste ano.
function GroupedChargeSection({
  charge,
  currentAnnualityId,
  canSendBoleto,
  sendingReceivableId,
  onSendBoleto,
  canProrrogateBoleto,
  onProrrogateBoleto,
  canCancelBoleto,
  onCancelBoleto,
  onExcluirLancamento,
  linkState,
}) {
  const conta = charge.contaReceber;
  const anos = charge.anuidades.map((item) => item.anoReferencia).join(" + ");

  return (
    <section className="overflow-hidden rounded-2xl border border-[#d4c0dc] bg-white shadow-[0_8px_30px_rgba(56,32,65,0.04)]">
      <header className="flex flex-col justify-between gap-4 border-b border-[#eee9f0] bg-[#faf6fc] px-5 py-5 sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#432059] text-white">
            <Layers size={19} />
          </div>
          <div>
            <h3 className="font-bold text-[#342b37]">
              Boleto agrupado · {anos}
            </h3>
            <p className="mt-1 max-w-xl text-xs leading-5 text-[#8a808e]">
              Esta anuidade é cobrada num boleto único junto com os anos
              abaixo. O envio e o pagamento acontecem por este boleto.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PaymentBadge paid={conta.pago} />
          <MessageStatusBadge
            sent={conta.mensagemEnviada}
            hasBoleto={conta.boletoGerado}
          />
          {canProrrogateBoleto && (
            <ProrrogateBoletoButton
              receivable={conta}
              onProrrogate={() => onProrrogateBoleto(conta)}
            />
          )}
          {canSendBoleto && (
            <SendBoletoButton
              receivable={conta}
              isSending={sendingReceivableId === conta.id}
              onSend={() => onSendBoleto(conta.id)}
            />
          )}
          {canCancelBoleto && (
            <CancelBoletoButton
              receivable={conta}
              onCancel={() => onCancelBoleto(conta)}
            />
          )}
          {canCancelBoleto && (
            <ExcluirLancamentoButton
              receivable={conta}
              onExcluir={() => onExcluirLancamento(conta)}
            />
          )}
        </div>
      </header>

      <div className="grid gap-3 px-5 py-5 sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
        <Information
          label="Documento"
          value={conta.numeroDocumento || `#${conta.id}`}
        />
        <Information
          label="Valor total"
          value={formatCurrency(conta.valorOriginal)}
        />
        <Information
          label="Em aberto"
          value={formatCurrency(conta.valorAberto)}
        />
        <Information
          label="Vencimento"
          value={formatDate(conta.dataVencimento)}
        />
      </div>

      <div className="border-t border-[#eee9f0] px-5 py-4 sm:px-6">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#988e9c]">
          Anos neste boleto
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {charge.anuidades.map((item) =>
            item.anuidadeId === currentAnnualityId ? (
              <span
                key={item.anuidadeId}
                className="inline-flex items-center gap-2 rounded-xl border border-[#432059] bg-[#432059] px-3 py-2 text-xs font-bold text-white"
              >
                {item.anoReferencia}
                <span className="font-semibold text-white/75">
                  {formatCurrency(item.valor)} · esta anuidade
                </span>
              </span>
            ) : (
              <Link
                key={item.anuidadeId}
                to={`/anuidades/${item.anuidadeId}`}
                state={linkState}
                className="inline-flex items-center gap-2 rounded-xl border border-[#dad3dd] bg-white px-3 py-2 text-xs font-bold text-[#554b59] transition hover:border-[#432059] hover:bg-[#f8f4fa]"
              >
                {item.anoReferencia}
                <span className="font-semibold text-[#8a808e]">
                  {formatCurrency(item.valor)}
                </span>
              </Link>
            ),
          )}
        </div>
      </div>
    </section>
  );
}

function ReceivablesSection({
  receivables,
  totals,
  canSendBoleto,
  sendingReceivableId,
  onSendBoleto,
  canProrrogateBoleto = false,
  onProrrogateBoleto,
  canCancelBoleto = false,
  onCancelBoleto,
  onExcluirLancamento,
  isGrouped = false,
}) {
  const showActionsColumn = canSendBoleto || canCancelBoleto;
  return (
    <section className="overflow-hidden rounded-2xl border border-[#e7e1e9] bg-white shadow-[0_8px_30px_rgba(56,32,65,0.04)]">
      <header className="flex flex-col justify-between gap-4 border-b border-[#eee9f0] px-5 py-5 sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f0e8f3] text-[#5d276d]">
            <Banknote size={19} />
          </div>
          <div>
            <h3 className="font-bold text-[#342b37]">Contas a receber</h3>
            <p className="mt-1 text-xs leading-5 text-[#8a808e]">
              Cobranças financeiras vinculadas a esta anuidade.
            </p>
          </div>
        </div>
        {receivables.length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="rounded-lg bg-[#f7f3f8] px-3 py-2 text-[#65486f]">
              Original: {formatCurrency(totals.original)}
            </span>
            <span className="rounded-lg bg-amber-50 px-3 py-2 text-amber-700">
              Em aberto: {formatCurrency(totals.open)}
            </span>
          </div>
        )}
      </header>

      {receivables.length === 0 ? (
        <div className="flex min-h-56 flex-col items-center justify-center px-5 py-10 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#f3edf5] text-[#653475]">
            <WalletCards size={25} />
          </div>
          <p className="mt-4 font-bold text-[#3d3340]">
            Nenhuma conta a receber vinculada
          </p>
          <p className="mt-2 max-w-md text-sm leading-6 text-[#8a808e]">
            O backend ainda não retornou cobranças para esta anuidade.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse">
              <thead className="bg-[#faf8fb]">
                <tr>
                  <TableHeading>Documento</TableHeading>
                  <TableHeading>Parcela</TableHeading>
                  <TableHeading>Vencimento</TableHeading>
                  <TableHeading>Valor original</TableHeading>
                  <TableHeading>Valor aberto</TableHeading>
                  <TableHeading>Situação</TableHeading>
                  <TableHeading>Pagamento</TableHeading>
                  <TableHeading>WhatsApp</TableHeading>
                  {showActionsColumn && <TableHeading>Ações</TableHeading>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f0ecf2]">
                {receivables.map((receivable) => (
                  <tr key={receivable.id} className="hover:bg-[#fcfafc]">
                    <TableCell strong>{receivable.numeroDocumento || `#${receivable.id}`}</TableCell>
                    <TableCell>{receivable.numeroParcela || "Não informada"}</TableCell>
                    <TableCell>{formatDate(receivable.dataVencimento)}</TableCell>
                    <TableCell strong>{formatCurrency(receivable.valorOriginal)}</TableCell>
                    <TableCell strong>{formatCurrency(receivable.valorAberto)}</TableCell>
                    <TableCell>{receivable.situacao || "Não informada"}</TableCell>
                    <TableCell><PaymentBadge paid={receivable.pago} /></TableCell>
                    <TableCell>
                      {isGrouped && !receivable.boletoGerado ? (
                        <GroupedReceivableBadge />
                      ) : (
                        <MessageStatusBadge
                          sent={receivable.mensagemEnviada}
                          hasBoleto={receivable.boletoGerado}
                        />
                      )}
                    </TableCell>
                    {showActionsColumn && (
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          {canProrrogateBoleto && (
                            <ProrrogateBoletoButton
                              receivable={receivable}
                              onProrrogate={() => onProrrogateBoleto(receivable)}
                            />
                          )}
                          {canSendBoleto && (
                            <SendBoletoButton
                              receivable={receivable}
                              isSending={sendingReceivableId === receivable.id}
                              onSend={() => onSendBoleto(receivable.id)}
                            />
                          )}
                          {canCancelBoleto && (
                            <CancelBoletoButton
                              receivable={receivable}
                              onCancel={() => onCancelBoleto(receivable)}
                            />
                          )}
                          {canCancelBoleto && (
                            <ExcluirLancamentoButton
                              receivable={receivable}
                              onExcluir={() => onExcluirLancamento(receivable)}
                            />
                          )}
                        </div>
                      </TableCell>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-[#f0ecf2] lg:hidden">
            {receivables.map((receivable) => (
              <article key={receivable.id} className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-[#342b37]">
                      {receivable.numeroDocumento || `Conta #${receivable.id}`}
                    </p>
                    <p className="mt-1 text-xs text-[#918794]">
                      Parcela {receivable.numeroParcela || "não informada"}
                    </p>
                  </div>
                  <PaymentBadge paid={receivable.pago} />
                </div>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <Information label="Vencimento" value={formatDate(receivable.dataVencimento)} />
                  <Information label="Situação" value={receivable.situacao || "Não informada"} />
                  <Information label="Valor original" value={formatCurrency(receivable.valorOriginal)} />
                  <Information label="Valor aberto" value={formatCurrency(receivable.valorAberto)} />
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {isGrouped && !receivable.boletoGerado ? (
                    <GroupedReceivableBadge />
                  ) : (
                    <MessageStatusBadge
                      sent={receivable.mensagemEnviada}
                      hasBoleto={receivable.boletoGerado}
                    />
                  )}
                  {canProrrogateBoleto && (
                    <ProrrogateBoletoButton
                      receivable={receivable}
                      onProrrogate={() => onProrrogateBoleto(receivable)}
                    />
                  )}
                  {canSendBoleto && (
                    <SendBoletoButton
                      receivable={receivable}
                      isSending={sendingReceivableId === receivable.id}
                      onSend={() => onSendBoleto(receivable.id)}
                    />
                  )}
                  {canCancelBoleto && (
                    <CancelBoletoButton
                      receivable={receivable}
                      onCancel={() => onCancelBoleto(receivable)}
                    />
                  )}
                  {canCancelBoleto && (
                    <ExcluirLancamentoButton
                      receivable={receivable}
                      onExcluir={() => onExcluirLancamento(receivable)}
                    />
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function SituationBadge({ value, dark = false }) {
  return (
    <span className={`inline-flex rounded-full border px-3 py-1.5 text-xs font-bold ${dark ? "border-white/15 bg-white/10 text-white/80" : "border-[#ded4e2] bg-[#f7f3f8] text-[#684974]"}`}>
      {value || "Não informada"}
    </span>
  );
}

function PaymentBadge({ paid }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-bold ${paid ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
      {paid ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
      {paid ? "Pago" : "Em aberto"}
    </span>
  );
}

function MessageStatusBadge({ sent, hasBoleto }) {
  if (!hasBoleto) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-[#e7e1e9] bg-[#faf8fb] px-2.5 py-1 text-xs font-bold text-[#a79cab]">
        Sem boleto
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-bold ${
        sent
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-[#ded4e2] bg-[#f7f3f8] text-[#684974]"
      }`}
    >
      {sent ? <CheckCircle2 size={13} /> : <MessageCircle size={13} />}
      {sent ? "Já enviada" : "Não enviada"}
    </span>
  );
}

// Conta individual de uma cobrança agrupada: não tem boleto próprio de
// propósito. "Sem boleto" aqui daria a entender que falta cobrar.
function GroupedReceivableBadge() {
  return (
    <span
      title="O boleto e o envio desta parte estão no boleto agrupado acima."
      className="inline-flex items-center gap-2 rounded-full border border-[#d4c0dc] bg-[#f6f0f9] px-2.5 py-1 text-xs font-bold text-[#5d276d]"
    >
      <Layers size={13} />
      No boleto agrupado
    </span>
  );
}

function SendBoletoButton({ receivable, isSending, onSend }) {
  if (!receivable.boletoGerado) return null;

  return (
    <button
      type="button"
      onClick={onSend}
      disabled={isSending}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {isSending ? (
        <LoaderCircle size={14} className="animate-spin" />
      ) : (
        <MessageCircle size={14} />
      )}
      {isSending
        ? "Enviando..."
        : receivable.mensagemEnviada
          ? "Reenviar"
          : "Enviar boleto"}
    </button>
  );
}

// Só aparece para conta com boleto e ainda em aberto. Contas individuais de
// cobrança agrupada não têm boleto próprio — a prorrogação é feita no boleto
// agrupado.
function ProrrogateBoletoButton({ receivable, onProrrogate }) {
  if (!receivable.boletoGerado || receivable.pago) return null;

  return (
    <button
      type="button"
      onClick={onProrrogate}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-[#dcd4df] bg-white px-3 text-xs font-bold text-[#5d276d] transition hover:border-[#432059] hover:bg-[#f8f4fa]"
    >
      <CalendarClock size={14} />
      Prorrogar
    </button>
  );
}

// Só aparece com boleto ativo — não dá pra cancelar o que já está cancelado.
function CancelBoletoButton({ receivable, onCancel }) {
  if (!receivable.boletoAtivoId) return null;

  return (
    <button
      type="button"
      onClick={onCancel}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100"
    >
      <Trash2 size={14} />
      Cancelar boleto
    </button>
  );
}

// Só aparece depois do boleto cancelado (precisa ter existido um boleto e
// não ter mais nenhum ativo) e enquanto o lançamento não tiver sido excluído.
function ExcluirLancamentoButton({ receivable, onExcluir }) {
  const situacao = receivable.situacao?.trim().toUpperCase();
  const podeExcluir =
    receivable.temBoleto &&
    !receivable.boletoAtivoId &&
    situacao !== "CANCELADO";

  if (!podeExcluir) return null;

  return (
    <button
      type="button"
      onClick={onExcluir}
      className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-bold text-red-700 transition hover:border-red-300 hover:bg-red-100"
    >
      <Trash2 size={14} />
      Excluir na Omie
    </button>
  );
}

function TableHeading({ children }) {
  return (
    <th className="whitespace-nowrap px-5 py-3.5 text-left text-[11px] font-bold uppercase tracking-[0.13em] text-[#8d8391]">
      {children}
    </th>
  );
}

function TableCell({ children, strong = false }) {
  return (
    <td className={`whitespace-nowrap px-5 py-4 text-sm ${strong ? "font-bold text-[#413646]" : "text-[#756a79]"}`}>
      {children}
    </td>
  );
}

function Information({ label, value }) {
  return (
    <div className="rounded-xl bg-[#faf8fb] p-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#988e9c]">
        {label}
      </p>
      <p className="mt-2 text-sm font-semibold text-[#554b59]">{value}</p>
    </div>
  );
}

function DetailsSkeleton() {
  return (
    <div className="space-y-6" aria-label="Carregando anuidade">
      <div className="h-5 w-44 animate-pulse rounded bg-[#e9e2eb]" />
      <div className="h-52 animate-pulse rounded-3xl bg-[#e9e2eb]" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="h-36 animate-pulse rounded-2xl bg-[#e9e2eb]" />
        ))}
      </div>
      <div className="h-52 animate-pulse rounded-2xl bg-[#e9e2eb]" />
      <div className="h-72 animate-pulse rounded-2xl bg-[#e9e2eb]" />
    </div>
  );
}
