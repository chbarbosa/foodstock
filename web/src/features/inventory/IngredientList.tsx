import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../shared/api/client';
import { validGrants } from '../../app/session';
import { isValidName } from '../../app/restaurantName';
import { defaults, identifier, isLow, readPermission } from './ingredients';
import type { Filters, GetIngredients, IngredientPage } from './ingredients';
import './ingredients.css';

interface Props {
  restaurantId: string | null;
  permissions: unknown;
  sessionKey: string | number; // Non-secret session generation, never a bearer.
  getIngredients: GetIngredients;
}

export function IngredientList({ restaurantId, permissions, sessionKey, getIngredients }: Props) {
  if (!restaurantId || !identifier.test(restaurantId) ||
      !validGrants(permissions) || !permissions.includes(readPermission)) return null;
  return <Browser key={JSON.stringify([sessionKey, restaurantId])}
    id={restaurantId} get={getIngredients} />;
}

type Result =
  | { phase: 'loading' | 'invalid' | 'unavailable' | 'failed' }
  | { phase: 'ready'; data: IngredientPage };

function Browser({ id, get }: { id: string; get: GetIngredients }) {
  const [draft, setDraft] = useState(defaults);
  const [invalid, setInvalid] = useState(false);
  const [applied, setApplied] = useState({ filters: defaults, page: 0 });
  const [result, setResult] = useState<Result>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function load(filters: Filters, page = 0) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setApplied({ filters, page });
    setResult({ phase: 'loading' });
    try {
      const data = await get(id, filters, page, controller.signal);
      if (!controller.signal.aborted) setResult({ phase: 'ready', data });
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setDraft(defaults);
        setInvalid(false);
        setApplied({ filters: defaults, page: 0 });
        setResult({ phase: 'unavailable' });
      } else {
        setResult({ phase: status === 400 ? 'invalid' : 'failed' });
      }
    }
  }

  if (!result) return <button onClick={() => void load(defaults)}>Ingredients</button>;
  if (result.phase === 'unavailable') return <p role="alert">Ingredients unavailable.</p>;
  const filtered = Boolean(applied.filters.name || applied.filters.stock);
  return <section className="ingredients" aria-label="Ingredients">
    <h2>Ingredients</h2>
    <form onSubmit={event => {
      event.preventDefault();
      const bad = draft.name !== '' && !isValidName(draft.name);
      setInvalid(bad);
      if (!bad) void load(draft);
    }}>
      <label>Ingredient name
        <input autoFocus value={draft.name} aria-invalid={invalid} onChange={event => {
          setDraft({ ...draft, name: event.target.value });
          setInvalid(false);
        }} />
      </label>
      {invalid && <p role="alert">Enter up to 120 valid characters or clear the name.</p>}
      <div className="choices">
        <label>Stock
          <select value={draft.stock} onChange={event => setDraft({ ...draft, stock: event.target.value })}>
            <option value="">All</option><option value="true">Low</option>
            <option value="false">Above minimum</option>
          </select>
        </label>
        <label>Name order
          <select value={draft.direction} onChange={event => setDraft({ ...draft, direction: event.target.value })}>
            <option value="asc">A to Z</option><option value="desc">Z to A</option>
          </select>
        </label>
      </div>
      <button>Apply</button>
      <button type="button" onClick={() => {
        setDraft(defaults);
        setInvalid(false);
        void load(defaults);
      }}>Clear</button>
    </form>
    {result.phase === 'loading' && <p role="status">Loading ingredients...</p>}
    {result.phase === 'invalid' && <p role="alert">Check the filters and try again.</p>}
    {result.phase === 'failed' && <>
      <p role="alert">Could not load ingredients.</p>
      <button onClick={() => void load(applied.filters, applied.page)}>Retry</button>
    </>}
    {result.phase === 'ready' && <Results data={result.data} filtered={filtered}
      go={page => void load(applied.filters, page)} />}
  </section>;
}

function Results({ data, filtered, go }: {
  data: IngredientPage; filtered: boolean; go: (page: number) => void;
}) {
  const { content, page, totalPages, totalElements } = data;
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Paging removes the active button. Respect focus if the user has moved on.
    if (document.activeElement === document.body) summary.current?.focus();
  }, [data]);
  return <>
    <p ref={summary} tabIndex={-1} role="status">{totalElements} {totalElements === 1 ? 'result' : 'results'}.{' '}
      {content.length ? `Page ${page + 1} of ${totalPages}.` :
        page > 0 ? 'This page is empty.' : filtered ? 'No matches.' : 'No ingredients yet.'}</p>
    {content.length > 0 && <div className="rows" tabIndex={0} role="region" aria-label="Ingredient results">
      <table>
        <thead><tr><th>Name</th><th>Quantity</th><th>Unit</th><th>Minimum</th><th>Status</th></tr></thead>
        <tbody>{content.map(row => <tr key={row.ingredientId}>
          <th scope="row">{row.name}</th><td>{row.quantity}</td><td>{row.unit}</td>
          <td>{row.minimumStock}</td><td>{isLow(row) ? <strong>Low</strong> : 'Above minimum'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <button disabled={page === 0} onClick={() => go(page - 1)}>Previous</button>
    <button disabled={page + 1 >= totalPages} onClick={() => go(page + 1)}>Next</button>
  </>;
}
