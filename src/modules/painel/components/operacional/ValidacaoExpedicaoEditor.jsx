import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@shared/components/ui/dialog";
import OrdemExpedicaoFields from "@painel/components/operacional/OrdemExpedicaoFields";
import {
  emptyDest,
  emptyOrigin,
  parseArr,
} from "@industrializacao/lib/indTransferEffects";
import { getLatestRecipeForProduct } from "@industrializacao/lib/recipeRevisions";
import {
  buildExpedicaoOperacao,
  validateExpedicaoOperacao,
} from "@industrializacao/lib/persistIndExpedicaoFromValidacao";

/** Saldo restante recalculado pelo volume atual do container (pendente = sem baixa). */
function seedOrigins(payload, containers) {
  const origins = parseArr(payload?.origins);
  if (!origins.length) return [emptyOrigin()];
  return origins.map((o) => {
    const live = containers.find((c) => c.id === o.container_id);
    const used = parseFloat(o.volume_used) || 0;
    return {
      ...emptyOrigin(),
      ...o,
      volume_used: used,
      remaining_stock: live
        ? (parseFloat(live.volume) || 0) - used
        : parseFloat(o.remaining_stock) || 0,
    };
  });
}

function seedDestinations(payload) {
  const destinations = parseArr(payload?.destinations);
  return destinations.length
    ? destinations.map((d) => ({ ...emptyDest("Expedição"), ...d }))
    : [emptyDest("Expedição")];
}

/**
 * Edição das origens (containers no pátio) e destinos de uma validação de
 * Expedição pendente. onSave(transbordoPayload) deve persistir e fechar.
 */
export default function ValidacaoExpedicaoEditor({
  open,
  onClose,
  onSave,
  validacao,
  indContainers = [],
  recipes = [],
  externalError = "",
}) {
  const { t } = useTranslation();
  const payload = validacao?.transbordo_payload || null;
  const productName = payload?.product || validacao?.produto_nome || "";

  const [origins, setOrigins] = useState([emptyOrigin()]);
  const [destinations, setDestinations] = useState([emptyDest("Expedição")]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const patioContainers = useMemo(
    () => (indContainers || []).filter((c) => c.status === "No Pátio"),
    [indContainers]
  );

  useEffect(() => {
    if (!open) return;
    setOrigins(seedOrigins(payload, indContainers || []));
    setDestinations(seedDestinations(payload));
    setError("");
  }, [open, validacao?.id]);

  const handleSave = async () => {
    const errorKey = validateExpedicaoOperacao({ origins, destinations });
    if (errorKey) {
      setError(t(`painel.operacional.ordemTransbordo.expedicao.errors.${errorKey}`));
      return;
    }
    const density =
      parseFloat(getLatestRecipeForProduct(recipes, productName)?.density) ||
      parseFloat(payload?.density) ||
      0;
    const operacao = buildExpedicaoOperacao({
      origins,
      destinations,
      density,
      containers: patioContainers,
      productName,
    });
    setSaving(true);
    setError("");
    try {
      await onSave({
        ...payload,
        density,
        densidade: density > 0 ? density : payload?.densidade || "",
        ...operacao,
      });
    } catch (err) {
      setError(
        err?.message || t("industrializacao.validacao.errors.editGeneric")
      );
    } finally {
      setSaving(false);
    }
  };

  const shownError = error || externalError;

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v && !saving) onClose();
      }}
    >
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {t("painel.operacional.ordemTransbordo.expedicao.editTitle")}
          </DialogTitle>
          <DialogDescription>
            {[validacao?.produto_nome, validacao?.cliente_nome]
              .filter(Boolean)
              .join(" · ")}
          </DialogDescription>
        </DialogHeader>

        {shownError ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {shownError}
          </div>
        ) : null}

        <OrdemExpedicaoFields
          productName={productName}
          recipes={recipes}
          patioContainers={patioContainers}
          origins={origins}
          destinations={destinations}
          onOriginsChange={setOrigins}
          onDestinationsChange={setDestinations}
        />

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving}
            onClick={onClose}
          >
            {t("common.cancel", "Cancelar")}
          </Button>
          <Button type="button" disabled={saving} onClick={handleSave}>
            {saving ? t("common.processing") : t("common.save", "Salvar")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
