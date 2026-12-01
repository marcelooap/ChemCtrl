import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@shared/components/ui/select";
import FieldLabel from "@industrializacao/components/transbordo/FieldLabel";
import DestinationBlock from "@industrializacao/components/transbordo/DestinationBlock";
import { emptyDest, emptyOrigin } from "@industrializacao/lib/indTransferEffects";
import { getLatestRecipeForProduct } from "@industrializacao/lib/recipeRevisions";
import { fmtNumber } from "@/i18n/formatters";

/**
 * Campos de Expedição reutilizados da tela Industrialização → Transbordo.
 * Origens = containers Ind no pátio; destino fixo = Expedição (placa/motorista).
 */
export default function OrdemExpedicaoFields({
  productName,
  recipes = [],
  patioContainers = [],
  origins,
  destinations,
  onOriginsChange,
  onDestinationsChange,
}) {
  const { t, i18n } = useTranslation();
  const na = t("common.notAvailable");
  const lang = i18n.language;

  const productContainers = useMemo(() => {
    if (!productName) return [];
    return (patioContainers || []).filter(
      (c) => c.status === "No Pátio" && (c.product || "") === productName
    );
  }, [patioContainers, productName]);

  const productDensity = useMemo(() => {
    return (
      parseFloat(getLatestRecipeForProduct(recipes, productName)?.density) || 0
    );
  }, [recipes, productName]);

  const originsVolume = useMemo(
    () =>
      (origins || []).reduce((s, o) => s + (parseFloat(o.volume_used) || 0), 0),
    [origins]
  );

  const tankKey = (c) =>
    `${String(c?.container_number || "").trim().toLowerCase()}|${String(
      c?.barril_number || ""
    )
      .trim()
      .toLowerCase()}`;

  /** Opções por linha: oculta tanka já usada, exceto se houver outro lote disponível. */
  const containersForOriginRow = (idx) => {
    const currentId = origins?.[idx]?.container_id || "";
    const selectedElsewhere = new Set(
      (origins || [])
        .map((o, i) => (i === idx ? null : o.container_id))
        .filter(Boolean)
    );

    const lotsByTank = new Map();
    for (const c of productContainers) {
      const key = tankKey(c);
      if (!lotsByTank.has(key)) lotsByTank.set(key, []);
      lotsByTank.get(key).push(c);
    }

    return productContainers.filter((c) => {
      if (c.id === currentId) return true;
      if (selectedElsewhere.has(c.id)) return false;

      const siblings = lotsByTank.get(tankKey(c)) || [];
      const selectedSibling = siblings.find((s) => selectedElsewhere.has(s.id));
      if (!selectedSibling) return true;

      // Tanka já usada em outra origem: só reaparece se houver mais de um lote.
      return siblings.length > 1;
    });
  };

  const fmt3 = (n) =>
    fmtNumber(
      n || 0,
      { minimumFractionDigits: 3, maximumFractionDigits: 3 },
      lang
    );

  const resolveContainer = (containerId) =>
    (patioContainers || []).find((c) => c.id === containerId) ||
    productContainers.find((c) => c.id === containerId) ||
    null;

  const handleOriginSelect = (idx, containerId) => {
    const c = resolveContainer(containerId);
    if (!c) return;
    const available = parseFloat(c.volume) || 0;
    const next = [...(origins || [])];
    next[idx] = {
      container_id: containerId,
      container_number: c.container_number || "",
      barril_number: c.barril_number || "",
      lot: c.lot || "",
      volume_used: 0,
      remaining_stock: available,
    };
    onOriginsChange(next);
  };

  const updateOrigin = (idx, field, value) => {
    const next = [...(origins || [])];
    if (field === "volume_used") {
      const vol = parseFloat(value) || 0;
      const containerId = next[idx]?.container_id;
      const c = resolveContainer(containerId);
      const available = parseFloat(c?.volume) || 0;
      next[idx] = {
        ...next[idx],
        volume_used: vol,
        remaining_stock: available - vol,
      };
    } else {
      next[idx] = { ...next[idx], [field]: value };
    }
    onOriginsChange(next);
  };

  const updateDest = (idx, field, value) => {
    const nextDests = [...(destinations || [])];
    nextDests[idx] = {
      ...nextDests[idx],
      [field]: value,
      type: "Expedição",
    };
    let nextOrigins = origins || [];
    if (
      field === "volume" &&
      nextDests.length > 1 &&
      nextOrigins.length === 1 &&
      nextOrigins[0]?.container_id
    ) {
      const destTotal = nextDests.reduce(
        (s, d) => s + (parseFloat(d.volume) || 0),
        0
      );
      const c = resolveContainer(nextOrigins[0].container_id);
      const available = parseFloat(c?.volume) || 0;
      nextOrigins = [
        {
          ...nextOrigins[0],
          volume_used: destTotal,
          remaining_stock: Math.max(0, available - destTotal),
        },
      ];
      onOriginsChange(nextOrigins);
    }
    onDestinationsChange(nextDests);
  };

  const addOrigin = () => {
    onOriginsChange([...(origins || []), emptyOrigin()]);
  };

  const removeLastOrigin = () => {
    if ((origins || []).length <= 1) return;
    onOriginsChange(origins.slice(0, -1));
  };

  const addDestination = () => {
    onDestinationsChange([
      ...(destinations || []),
      emptyDest("Expedição"),
    ]);
  };

  const removeDestination = (idx) => {
    onDestinationsChange(
      (destinations || []).filter((_, i) => i !== idx)
    );
  };

  if (!productName) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("painel.operacional.ordemTransbordo.expedicao.selectProductHint", {
          defaultValue:
            "Selecione o produto para carregar os containers no pátio.",
        })}
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-sm font-bold text-primary">
            {t("containers.transferPage.originsTitle")}
          </h4>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs h-7"
            onClick={addOrigin}
          >
            <Plus className="w-3 h-3 mr-1" />
            {t("containers.transferPage.addOrigin")}
          </Button>
        </div>
        {productContainers.length === 0 && (
          <p className="text-xs text-amber-700 mb-2">
            {t("painel.operacional.ordemTransbordo.expedicao.emptyPatio", {
              defaultValue:
                "Não há containers no pátio para este produto.",
            })}
          </p>
        )}
        {(origins || []).map((o, idx) => (
          <div
            key={`${o.container_id || "empty"}-${idx}`}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border rounded-lg p-3 mb-2 bg-card"
          >
            <div>
              <FieldLabel>{t("containers.transferPage.container")}</FieldLabel>
              <Select
                value={o.container_id || undefined}
                onValueChange={(v) => handleOriginSelect(idx, v)}
              >
                <SelectTrigger className="text-sm">
                  <SelectValue
                    placeholder={t("containers.transferPage.selectContainer")}
                  />
                </SelectTrigger>
                <SelectContent>
                  {containersForOriginRow(idx).map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.container_number || na} - {c.barril_number || na}
                      {c.lot ? ` · ${c.lot}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <FieldLabel>{t("containers.transferPage.lotAuto")}</FieldLabel>
              <Input
                value={o.lot || ""}
                readOnly
                className="bg-muted/50 text-sm"
                placeholder={t("containers.transferPage.auto")}
              />
            </div>
            <div>
              <FieldLabel>
                {t("containers.transferPage.volumeWithdrawn")}
              </FieldLabel>
              <Input
                type="number"
                value={o.volume_used || ""}
                onChange={(e) =>
                  updateOrigin(idx, "volume_used", e.target.value)
                }
                placeholder="0"
              />
            </div>
            <div>
              <FieldLabel>
                {t("containers.transferPage.remainingStock")}
              </FieldLabel>
              <Input
                value={fmt3(o.remaining_stock)}
                readOnly
                className="bg-muted/50 text-sm font-semibold"
                style={{
                  color: o.remaining_stock < 0 ? "#EF4444" : "#065F46",
                }}
              />
            </div>
          </div>
        ))}
        {(origins || []).length > 1 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-xs text-red-500"
            onClick={removeLastOrigin}
          >
            <Trash2 className="w-3 h-3 mr-1" />
            {t("containers.transferPage.removeLastOrigin")}
          </Button>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between mb-3">
          <h4 className="text-sm font-bold text-primary">
            {t("containers.transferPage.destinationTitle")}
          </h4>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-xs h-7"
            onClick={addDestination}
          >
            <Plus className="w-3 h-3 mr-1" />
            {t("containers.transferPage.addDestination")}
          </Button>
        </div>
        {(destinations || []).map((d, idx) => (
          <DestinationBlock
            key={idx}
            dest={{ ...d, type: "Expedição" }}
            idx={idx}
            total={(destinations || []).length}
            originsVolume={originsVolume}
            productDensity={productDensity}
            onUpdate={updateDest}
            onRemove={removeDestination}
            lockedType="Expedição"
          />
        ))}
      </div>
    </div>
  );
}
