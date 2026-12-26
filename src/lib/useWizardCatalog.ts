"use client";

/**
 * API-backed catalog state for the New Listing Wizard (P4-05.2).
 *
 * The wizard keeps its legacy form shape: `brand`/`model` are display names,
 * `bodyType` is a legacy id, `city` is a display name and the free-zone id stays
 * untouched. Selections made from the API are tracked separately as UUIDs and
 * translated back to names only at the save boundary
 * (`toLegacyCatalogFields`), so no UUID reaches localStorage.
 *
 * Each collection owns its own resource and cache: a failing cities request
 * leaves provinces, makes and body types usable.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  getBodyTypes,
  getCategories,
  getCities,
  getMakes,
  getModels,
  getProvinces,
  invalidateBodyTypes,
  invalidateCategories,
  invalidateCities,
  invalidateMakes,
  invalidateModels,
  invalidateProvinces,
} from "@/lib/catalogData";
import { toLegacyCatalogFields, type LegacyCatalogFields } from "@/lib/catalogMapping";
import {
  APPROVED_CATEGORY_SLUG,
  clearLocationSelection,
  emptyCatalogSelection,
  findMakeIdByName,
  findModelIdByName,
  resolveBodyTypeDisplay,
  selectCatalogCity,
  selectCity,
  selectMake,
  selectModel,
  selectProvince,
  type BodyTypeDisplay,
  type CatalogSelection,
} from "@/lib/catalogSelection";
import { useCatalogResource, type CatalogResource } from "@/lib/catalogResource";
import {
  resolveCitySelection,
  resolveProvinceForZone,
  type CitySelectionResolution,
} from "@/lib/cityZones";
import type { City, Province } from "@/lib/api/locations";
import type { TaxonomyBodyType, TaxonomyMake, TaxonomyModel } from "@/lib/api/taxonomy";

export interface LegacyBodyTypeOption {
  id: string;
  label: string;
}

export interface WizardCatalogValues {
  brand: string;
  model: string;
  city: string;
  bodyType: string;
}

export interface UseWizardCatalogOptions {
  values: WizardCatalogValues;
  legacyBodyTypes: readonly LegacyBodyTypeOption[];
  /** UI zone ID used only to derive the verified province context for cities. */
  zoneId?: string;
  zoneProvince: string;
  zoneName: string;
  isEditMode: boolean;
  /** Reuses the wizard's existing brand/model autofill behaviour. */
  applyAutoFill: (patch: { brand?: string; model?: string; trim?: string }) => void;
  setCity: (value: string) => void;
  setBodyType: (value: string) => void;
}

export interface WizardCatalogHandlers {
  selectMake: (name: string) => void;
  selectModel: (name: string) => void;
  selectBodyType: (label: string) => void;
  selectProvince: (name: string) => void;
  pickCity: (name: string) => void;
  typeCity: (value: string) => void;
  /** Clears the selected province and city when the legacy zone changes. */
  clearLocation: () => void;
}

export interface WizardCatalog {
  selection: CatalogSelection;
  /** Exact backend slugs for the selected category, make and model. */
  selectedSlugs: {
    categorySlug: string | null;
    makeSlug: string | null;
    modelSlug: string | null;
  };
  resources: {
    categories: CatalogResource<{ id: string; slug: string; name: string; sortOrder: number }>;
    makes: CatalogResource<TaxonomyMake>;
    models: CatalogResource<TaxonomyModel>;
    bodyTypes: CatalogResource<TaxonomyBodyType>;
    provinces: CatalogResource<Province>;
    cities: CatalogResource<City>;
  };
  options: {
    makes: string[];
    models: string[];
    bodyTypes: string[];
    provinces: string[];
    cities: string[];
  };
  bodyTypeDisplay: BodyTypeDisplay;
  legacy: {
    make: boolean;
    model: boolean;
    bodyType: boolean;
  };
  legacyFields: LegacyCatalogFields;
  /** Result of resolving the city label against the active province/city catalog. */
  cityResolution: CitySelectionResolution;
  handlers: WizardCatalogHandlers;
}

export function useWizardCatalog(options: UseWizardCatalogOptions): WizardCatalog {
  const {
    values,
    legacyBodyTypes,
    zoneId = "",
    zoneProvince,
    zoneName,
    isEditMode,
    applyAutoFill,
    setCity,
    setBodyType,
  } = options;

  const [selection, setSelection] = useState<CatalogSelection>(emptyCatalogSelection);

  const categories = useCatalogResource(() => getCategories(), [], invalidateCategories);
  const approvedCategoryId = useMemo(
    () => categories.data.find((category) => category.slug === APPROVED_CATEGORY_SLUG)?.id ?? null,
    [categories.data],
  );

  useEffect(() => {
    if (!approvedCategoryId) return;
    setSelection((previous) =>
      previous.categoryId === approvedCategoryId
        ? previous
        : { ...previous, categoryId: approvedCategoryId },
    );
  }, [approvedCategoryId]);

  const makes = useCatalogResource(() => getMakes(), [], invalidateMakes);
  const models = useCatalogResource(
    selection.makeId ? () => getModels(selection.makeId as string) : null,
    [selection.makeId],
    invalidateModels,
  );
  const bodyTypes = useCatalogResource(
    approvedCategoryId ? () => getBodyTypes(approvedCategoryId) : null,
    [approvedCategoryId],
    invalidateBodyTypes,
  );
  const provinces = useCatalogResource(() => getProvinces(), [], invalidateProvinces);
  const zoneProvinceRow = useMemo(
    () => resolveProvinceForZone(zoneId || null, provinces.data),
    [zoneId, provinces.data],
  );
  const effectiveProvinceId = selection.provinceId ?? zoneProvinceRow?.id ?? null;
  const cities = useCatalogResource(
    effectiveProvinceId ? () => getCities(effectiveProvinceId) : null,
    [effectiveProvinceId],
    invalidateCities,
  );

  // A saved draft may already hold one of the API values; resolve its id so the
  // dependent pickers work without changing the stored value.
  useEffect(() => {
    if (selection.makeId) return;
    const id = findMakeIdByName(makes.data, values.brand);
    if (!id) return;
    setSelection((previous) => (previous.makeId ? previous : { ...previous, makeId: id }));
  }, [selection.makeId, values.brand, makes.data]);

  useEffect(() => {
    if (selection.modelId) return;
    const id = findModelIdByName(models.data, values.model);
    if (!id) return;
    setSelection((previous) => (previous.modelId ? previous : { ...previous, modelId: id }));
  }, [selection.modelId, values.model, models.data]);

  const bodyTypeDisplay = useMemo(
    () => resolveBodyTypeDisplay(values.bodyType, bodyTypes.data, legacyBodyTypes),
    [values.bodyType, bodyTypes.data, legacyBodyTypes],
  );

  const makeOptions = useMemo(() => makes.data.map((make) => make.name), [makes.data]);
  const modelOptions = useMemo(() => models.data.map((model) => model.name), [models.data]);
  const bodyTypeOptions = useMemo(
    () => bodyTypes.data.map((bodyType) => bodyType.name),
    [bodyTypes.data],
  );
  const provinceOptions = useMemo(
    () => provinces.data.map((province) => province.name),
    [provinces.data],
  );
  const cityOptions = useMemo(() => cities.data.map((city) => city.name), [cities.data]);

  const selectedCity = useMemo(
    () =>
      selection.cityId
        ? cities.data.find(
            (city) =>
              city.id === selection.cityId &&
              (city as City & { isActive?: boolean }).isActive !== false,
          ) ?? null
        : null,
    [cities.data, selection.cityId],
  );

  const cityResolution = useMemo<CitySelectionResolution>(() => {
    const label = values.city.trim();
    if (!label) return { status: "empty" };
    if (provinces.status === "loading" || provinces.status === "idle") {
      return { status: "loading" };
    }
    if (provinces.status === "error") {
      return { status: "unavailable", reason: "catalog_error", label };
    }
    if (effectiveProvinceId && (cities.status === "loading" || cities.status === "idle")) {
      return { status: "loading" };
    }
    if (effectiveProvinceId && cities.status === "error") {
      return { status: "unavailable", reason: "catalog_error", label };
    }
    return resolveCitySelection({
      label,
      selectedProvinceId: selection.provinceId,
      zoneId: selection.provinceId ? null : zoneId || null,
      provinces: provinces.data,
      cities: cities.data,
    });
  }, [
    values.city,
    provinces.status,
    provinces.data,
    effectiveProvinceId,
    cities.status,
    cities.data,
    selection.provinceId,
    zoneId,
  ]);

  // The selected catalog city is the source of truth for the city label.
  useEffect(() => {
    if (!selectedCity) return;
    if (values.city !== selectedCity.name) setCity(selectedCity.name);
  }, [selectedCity, values.city, setCity]);

  // An exact/reviewed-alias label becomes a catalog selection only after the
  // active province and its active cities are ready and unambiguous.
  useEffect(() => {
    if (selection.cityId || cityResolution.status !== "resolved") return;
    const resolved = cityResolution;
    setSelection((previous) => {
      if (previous.cityId) return previous;
      const withProvince =
        previous.provinceId === resolved.province.id
          ? previous
          : selectProvince(previous, resolved.province.id);
      return selectCatalogCity(withProvince, resolved.city);
    });
  }, [selection.cityId, cityResolution]);

  // Drop a stale selected city UUID when the active catalog no longer has it.
  useEffect(() => {
    if (!selection.cityId) return;
    if (provinces.status !== "ready") return;
    if (effectiveProvinceId && cities.status !== "ready") return;
    if (selectedCity) return;
    setSelection((previous) =>
      previous.cityId === selection.cityId ? selectCity(previous, null) : previous,
    );
  }, [selection.cityId, provinces.status, effectiveProvinceId, cities.status, selectedCity]);

  const legacyFlags = useMemo(
    () => ({
      make:
        makes.status === "ready" &&
        !!values.brand &&
        !makeOptions.some((name) => name === values.brand),
      model:
        models.status === "ready" &&
        !!values.model &&
        !modelOptions.some((name) => name === values.model),
      bodyType: bodyTypes.status === "ready" && bodyTypeDisplay.isLegacy && !!values.bodyType,
    }),
    [
      makes.status,
      models.status,
      bodyTypes.status,
      values.brand,
      values.model,
      values.bodyType,
      makeOptions,
      modelOptions,
      bodyTypeDisplay.isLegacy,
    ],
  );

  const legacyFields = useMemo(
    () =>
      toLegacyCatalogFields({
        selection: {
          makeId: selection.makeId,
          modelId: selection.modelId,
          provinceId: selection.provinceId,
          bodyTypeSlug: values.bodyType,
        },
        makes: makes.data,
        models: models.data,
        provinces: provinces.data,
        fallback: {
          brand: values.brand,
          model: values.model,
          bodyType: values.bodyType,
          province: zoneProvince,
          city: values.city,
          zoneName,
        },
      }),
    [
      selection.makeId,
      selection.modelId,
      selection.provinceId,
      values.brand,
      values.model,
      values.bodyType,
      values.city,
      makes.data,
      models.data,
      provinces.data,
      zoneProvince,
      zoneName,
    ],
  );

  const handleSelectMake = useCallback(
    (name: string) => {
      if (isEditMode) return;
      const make = makes.data.find((row) => row.name === name) ?? null;
      setSelection((previous) => selectMake(previous, make?.id ?? null));
      applyAutoFill({ brand: name, model: "", trim: "" });
    },
    [isEditMode, makes.data, applyAutoFill],
  );

  const handleSelectModel = useCallback(
    (name: string) => {
      if (isEditMode) return;
      const model = models.data.find((row) => row.name === name) ?? null;
      setSelection((previous) => selectModel(previous, model?.id ?? null));
      applyAutoFill({ model: name, trim: "" });
    },
    [isEditMode, models.data, applyAutoFill],
  );

  const handleSelectBodyType = useCallback(
    (label: string) => {
      const option = bodyTypes.data.find((row) => row.name === label);
      setBodyType(option ? option.slug : label);
    },
    [bodyTypes.data, setBodyType],
  );

  const handleSelectProvince = useCallback(
    (name: string) => {
      const province = provinces.data.find((row) => row.name === name) ?? null;
      const nextProvinceId = province?.id ?? null;
      const changed = nextProvinceId !== selection.provinceId;

      setSelection((previous) => selectProvince(previous, nextProvinceId));
      // A city chosen for the previous province is no longer valid.
      if (changed) setCity("");
    },
    [provinces.data, selection.provinceId, setCity],
  );

  const handlePickCity = useCallback(
    (name: string) => {
      const result = resolveCitySelection({
        label: name,
        selectedProvinceId: selection.provinceId,
        zoneId: selection.provinceId ? null : zoneId || null,
        provinces: provinces.data,
        cities: cities.data,
      });
      if (result.status === "resolved") {
        setSelection((previous) => {
          const withProvince =
            previous.provinceId === result.province.id
              ? previous
              : selectProvince(previous, result.province.id);
          return selectCatalogCity(withProvince, result.city);
        });
        setCity(result.city.name);
        return;
      }
      // Unavailable, ambiguous or not-yet-loaded labels keep the visible text
      // but never keep or invent a city UUID.
      setSelection((previous) =>
        previous.cityId ? selectCity(previous, null) : previous,
      );
      setCity(name.trim());
    },
    [cities.data, provinces.data, selection.provinceId, zoneId, setCity],
  );

  const handleTypeCity = useCallback(
    (value: string) => {
      setCity(value);
      // Typing a free-text city detaches it from the selected API city.
      setSelection((previous) => (previous.cityId ? selectCity(previous, null) : previous));
    },
    [setCity],
  );

  const handleClearLocation = useCallback(() => {
    setSelection((previous) => clearLocationSelection(previous));
    setCity("");
  }, [setCity]);

  const handlers = useMemo<WizardCatalogHandlers>(
    () => ({
      selectMake: handleSelectMake,
      selectModel: handleSelectModel,
      selectBodyType: handleSelectBodyType,
      selectProvince: handleSelectProvince,
      pickCity: handlePickCity,
      typeCity: handleTypeCity,
      clearLocation: handleClearLocation,
    }),
    [
      handleSelectMake,
      handleSelectModel,
      handleSelectBodyType,
      handleSelectProvince,
      handlePickCity,
      handleTypeCity,
      handleClearLocation,
    ],
  );

  const selectedSlugs = useMemo(
    () => ({
      categorySlug:
        categories.data.find((category) => category.id === selection.categoryId)?.slug ?? null,
      makeSlug: makes.data.find((make) => make.id === selection.makeId)?.slug ?? null,
      modelSlug: models.data.find((model) => model.id === selection.modelId)?.slug ?? null,
    }),
    [
      categories.data,
      makes.data,
      models.data,
      selection.categoryId,
      selection.makeId,
      selection.modelId,
    ],
  );

  return {
    selection,
    selectedSlugs,
    resources: { categories, makes, models, bodyTypes, provinces, cities },
    options: {
      makes: makeOptions,
      models: modelOptions,
      bodyTypes: bodyTypeOptions,
      provinces: provinceOptions,
      cities: cityOptions,
    },
    bodyTypeDisplay,
    legacy: legacyFlags,
    legacyFields,
    cityResolution,
    handlers,
  };
}
