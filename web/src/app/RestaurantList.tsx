import { useEffect, useRef, useState } from 'react';
import type { SessionController } from './session';
import { ApiError } from '../shared/api/client';
import { isValidName } from './restaurantName';

type Details =
  | { id: string; phase: 'loading' | 'unavailable' | 'failed' | 'uncertain' }
  | { id: string; phase: 'ready'; name: string }
  | { id: string; phase: 'editing' | 'saving'; name: string; draft: string; error?: string };

export function RestaurantList({ session, ids }: { session: SessionController; ids: string[] }) {
  const [details, setDetails] = useState<Details>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function request(id: string, edit?: Extract<Details, { draft: string }>) {
    active.current?.abort();
    session.selectRestaurant(id);
    if (!session.hasPermission(id, 'restaurant:read')) {
      setDetails(undefined);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setDetails(edit ? { ...edit, phase: 'saving', error: undefined } : { id, phase: 'loading' });
    try {
      const result = await session.restaurant(id, controller.signal, edit?.draft);
      if (!controller.signal.aborted) setDetails({ id, phase: 'ready', name: result.name });
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 403 || status === 404) {
        setDetails({ id, phase: 'unavailable' });
      } else if (edit && status === 400) {
        setDetails({ ...edit, error: 'Check the restaurant name and try again.' });
      } else {
        setDetails({ id, phase: edit ? 'uncertain' : 'failed' });
      }
    }
  }

  function save() {
    if (details?.phase !== 'editing') return;
    if (!isValidName(details.draft)) {
      setDetails({ ...details, error: 'Enter a nonblank name of up to 120 valid characters.' });
      return;
    }
    void request(details.id, details);
  }

  return <>
    <ul className="restaurants">{ids.map(id => <li key={id}>
      {session.hasPermission(id, 'restaurant:read') || session.hasPermission(id, 'inventory:ingredients:read')
        ? <button aria-pressed={session.getSnapshot().selectedRestaurantId === id} disabled={details?.id === id && details.phase === 'saving'}
            onClick={() => void request(id)}>{id}</button>
        : id}
    </li>)}</ul>
    {details && <section className="details" aria-label="Restaurant details">
      {details.phase === 'loading' && <p role="status">Loading restaurant…</p>}
      {details.phase === 'unavailable' && <p role="alert">Restaurant unavailable.</p>}
      {(details.phase === 'failed' || details.phase === 'uncertain') && <>
        <p role="alert">{details.phase === 'failed' ? 'Could not load restaurant.' : 'Save could not be confirmed. Reload to check the name.'}</p>
        <button onClick={() => void request(details.id)}>Reload</button>
      </>}
      {'name' in details && <h3>{details.name}</h3>}
      {details.phase === 'ready' && session.hasPermission(details.id, 'restaurant:update') &&
        <button onClick={() => setDetails({ ...details, phase: 'editing', draft: details.name })}>Edit</button>}
      {'draft' in details && <form onSubmit={event => { event.preventDefault(); save(); }}>
        <label>Restaurant name<textarea rows={2} disabled={details.phase === 'saving'}
          value={details.draft} aria-invalid={!!details.error}
          onChange={event => setDetails({ ...details, draft: event.target.value, error: undefined })} /></label>
        {details.error && <p role="alert">{details.error}</p>}
        <button disabled={details.phase === 'saving'}>Save</button>
        <button type="button" disabled={details.phase === 'saving'}
          onClick={() => setDetails({ id: details.id, phase: 'ready', name: details.name })}>Cancel</button>
        {details.phase === 'saving' && <p role="status">Saving…</p>}
      </form>}
    </section>}
  </>;
}
