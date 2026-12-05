import {
  Autocomplete,
  Box,
  CircularProgress,
  MenuItem,
  TextField,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";
import { COUNTRIES } from "~/lib/location/countries";

/**
 * Country → State → City, against the canonical place tables.
 *
 * The point of this control is that two vendors in the same place end up with
 * the same `cityId`. So the city box is a search over real places (keys and
 * aliases — "ph" finds Port Harcourt, "lekki phase 1" finds Lekki) rather than
 * a text field with suggestions. It stays `freeSolo`: a vendor somewhere the
 * dataset does not know yet can still type it, the server tries once more to
 * resolve the text, and an admin sees whatever is left in the places report.
 *
 * Plain fetches against /api/v1/locations, cached per URL for the life of the
 * page — the data changes with a deploy, not with traffic.
 */

export type LocationValue = {
  /** ISO 3166-1 alpha-2. */
  country: string;
  stateId: number | null;
  stateName: string;
  cityId: number | null;
  cityName: string;
};

export const EMPTY_LOCATION: LocationValue = {
  country: "NG",
  stateId: null,
  stateName: "",
  cityId: null,
  cityName: "",
};

type StateOption = { id: number; code: string | null; name: string; type: string | null };

export type PlaceOption = {
  id: number;
  name: string;
  slug: string;
  type: string | null;
  stateId: number;
  stateName: string;
  metroId: number | null;
  metroName: string | null;
};

type ApiBody<T> = { success: true; data: T } | { success: false; error: { message: string } };

const cache = new Map<string, Promise<unknown>>();

function getJson<T>(url: string): Promise<T | null> {
  const hit = cache.get(url) as Promise<T | null> | undefined;
  if (hit) return hit;
  const request = fetch(url)
    .then((res) => res.json() as Promise<ApiBody<T>>)
    .then((body) => (body.success ? body.data : null))
    .catch(() => null);
  cache.set(url, request);
  return request;
}

/** "Area of Lagos" / "LGA · Rivers" / "City · Oyo" — what tells two Surulere apart. */
export function describePlace(place: PlaceOption): string {
  if (place.metroName) {
    const area = `Area of ${place.metroName}`;
    return place.metroName === place.stateName ? area : `${area} · ${place.stateName}`;
  }
  const kind =
    place.type === "municipality"
      ? "LGA"
      : place.type === "area"
        ? "Area"
        : place.type === "city" || place.type === "capital"
          ? "City"
          : "Place";
  return `${kind} · ${place.stateName}`;
}

export function LocationPicker({
  value,
  onChange,
  disabled = false,
  showCountry = true,
  cityRequired = true,
  cityHelperText,
}: {
  value: LocationValue;
  onChange: (next: LocationValue) => void;
  disabled?: boolean;
  /** Hide the country when it is fixed (settings: a store's country drives its currency). */
  showCountry?: boolean;
  cityRequired?: boolean;
  cityHelperText?: string;
}) {
  const [states, setStates] = useState<StateOption[] | null>(null);
  const [options, setOptions] = useState<PlaceOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [input, setInput] = useState(value.cityName);
  const latestQuery = useRef(0);

  // States for the chosen country. Null while loading; [] when the dataset has
  // none (a city-state), in which case the state box becomes free text.
  useEffect(() => {
    let live = true;
    getJson<{ states: StateOption[] }>(
      `/api/v1/locations/countries/${encodeURIComponent(value.country)}/states`,
    ).then((data) => {
      if (live) setStates(data?.states ?? []);
    });
    return () => {
      live = false;
    };
  }, [value.country]);

  // Keep the visible text in step with a value set from outside (settings load).
  const lastCityName = useRef(value.cityName);
  useEffect(() => {
    if (lastCityName.current !== value.cityName) {
      lastCityName.current = value.cityName;
      // Deferred so the Autocomplete's own input handling settles first.
      const timer = setTimeout(() => setInput(value.cityName), 0);
      return () => clearTimeout(timer);
    }
  }, [value.cityName]);

  // Type-ahead: the state's places when empty, matching places as you type.
  useEffect(() => {
    const query = input.trim();
    const ticket = ++latestQuery.current;
    const params = new URLSearchParams({ country: value.country, q: query, limit: "15" });
    if (value.stateId) params.set("state", String(value.stateId));
    const timer = setTimeout(
      () => {
        setSearching(true);
        getJson<{ cities: PlaceOption[] }>(`/api/v1/locations/cities/search?${params}`).then(
          (data) => {
            if (ticket !== latestQuery.current) return;
            setOptions(data?.cities ?? []);
            setSearching(false);
          },
        );
      },
      query ? 180 : 0,
    );
    return () => clearTimeout(timer);
  }, [input, value.country, value.stateId]);

  const selected = useMemo<PlaceOption | string | null>(() => {
    if (value.cityId) {
      return (
        options.find((o) => o.id === value.cityId) ?? {
          id: value.cityId,
          name: value.cityName,
          slug: "",
          type: null,
          stateId: value.stateId ?? 0,
          stateName: value.stateName,
          metroId: null,
          metroName: null,
        }
      );
    }
    return value.cityName || null;
  }, [options, value.cityId, value.cityName, value.stateId, value.stateName]);

  function pickPlace(place: PlaceOption) {
    onChange({
      country: value.country,
      stateId: place.stateId,
      stateName: place.stateName,
      cityId: place.id,
      cityName: place.name,
    });
  }

  function typeCity(text: string) {
    onChange({ ...value, cityId: null, cityName: text });
  }

  /** A typed name that is a known place or alias snaps to it on blur. */
  async function snapToPlace() {
    const text = input.trim();
    if (!text || value.cityId) return;
    const params = new URLSearchParams({ country: value.country, q: text });
    if (value.stateId) params.set("state", String(value.stateId));
    if (value.stateName) params.set("stateName", value.stateName);
    const data = await getJson<{ city: PlaceOption | null }>(
      `/api/v1/locations/cities/resolve?${params}`,
    );
    if (data?.city) pickPlace(data.city);
    else typeCity(text);
  }

  const stateFreeText = states !== null && states.length === 0;

  return (
    <>
      {showCountry ? (
        <TextField
          select
          label="Country"
          required
          fullWidth
          disabled={disabled}
          value={value.country}
          onChange={(e) =>
            onChange({
              country: e.target.value,
              stateId: null,
              stateName: "",
              cityId: null,
              cityName: "",
            })
          }
        >
          {COUNTRIES.map((c) => (
            <MenuItem key={c.code} value={c.code}>
              {c.flag} {c.name}
              {c.currency ? ` (${c.currency})` : ""}
            </MenuItem>
          ))}
        </TextField>
      ) : null}

      {stateFreeText ? (
        <TextField
          label="State / Province"
          fullWidth
          disabled={disabled}
          value={value.stateName}
          onChange={(e) => onChange({ ...value, stateId: null, stateName: e.target.value })}
        />
      ) : (
        <TextField
          select
          label="State / Province"
          fullWidth
          disabled={disabled || states === null}
          value={value.stateId ? String(value.stateId) : ""}
          onChange={(e) => {
            const id = Number(e.target.value) || null;
            const state = states?.find((s) => s.id === id) ?? null;
            // A new state empties the city — a city belongs to one state.
            onChange({
              country: value.country,
              stateId: state?.id ?? null,
              stateName: state?.name ?? "",
              cityId: null,
              cityName: "",
            });
          }}
          helperText={states === null ? "Loading…" : "Narrows the city search to this state."}
        >
          <MenuItem value="">
            <em>Any state</em>
          </MenuItem>
          {(states ?? []).map((s) => (
            <MenuItem key={s.id} value={String(s.id)}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
      )}

      <Autocomplete<PlaceOption, false, false, true>
        freeSolo
        autoHighlight
        disabled={disabled}
        options={options}
        value={selected}
        inputValue={input}
        loading={searching}
        filterOptions={(x) => x}
        getOptionLabel={(option) => (typeof option === "string" ? option : option.name)}
        isOptionEqualToValue={(option, current) =>
          typeof current !== "string" && option.id === current.id
        }
        onInputChange={(_e, text, reason) => {
          setInput(text);
          if (reason === "input") typeCity(text);
          if (reason === "clear") typeCity("");
        }}
        onChange={(_e, option) => {
          if (option && typeof option !== "string") pickPlace(option);
          else if (typeof option === "string") typeCity(option);
          else typeCity("");
        }}
        onBlur={() => void snapToPlace()}
        renderOption={(props, option) => {
          const { key, ...rest } = props as typeof props & { key: string };
          return (
            <Box component="li" key={key} {...rest} sx={{ display: "block !important" }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {option.name}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {describePlace(option)}
              </Typography>
            </Box>
          );
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            label="City or area"
            required={cityRequired}
            placeholder={value.stateId ? "Start typing…" : "e.g. Lekki, Port Harcourt, Wuse"}
            helperText={
              cityHelperText ??
              "Shoppers filter by city, so pick the place from the list — one spelling for everyone. Not listed? Type it anyway."
            }
            slotProps={{
              ...params.slotProps,
              input: {
                ...params.slotProps.input,
                endAdornment: (
                  <>
                    {searching ? <CircularProgress color="inherit" size={16} /> : null}
                    {params.slotProps.input.endAdornment}
                  </>
                ),
              },
            }}
          />
        )}
      />
    </>
  );
}
