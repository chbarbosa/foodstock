import { IngredientList } from '../features/inventory/IngredientList';
import { RestaurantList } from './RestaurantList';
import { useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { SessionController } from './session';
import './app.css';
export function App() {
  const [session] = useState(() => new SessionController());
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  function submit(event: FormEvent) {
    event.preventDefault(); if (state.busy) return;
    const trimmed = email.trim();
    if (!trimmed || !password) { setMissing(true); return; }
    const value = password; setPassword(''); setMissing(false); void session.signIn(trimmed, value);
  }
  return <main className="app"><h1>FoodStock</h1>
    {!state.signedIn ? <form onSubmit={submit} noValidate><h2>Sign in</h2>
      <label>Email<input type="email" value={email} disabled={state.busy} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Password<input type="password" value={password} disabled={state.busy} onChange={(event) => setPassword(event.target.value)} /></label>
      <button disabled={state.busy}>Sign in</button>{state.busy && <p role="status">Signing in</p>}
      {(missing || state.message) && <p role="alert">{missing ? 'Enter your email and password.' : state.message}</p>}
    </form> : <section><h2>Your restaurants</h2>
      {state.restaurants?.length === 0 && <p>You have no accessible restaurants.</p>}
      {state.restaurants !== null && state.restaurants.length > 0 && <RestaurantList session={session} ids={state.restaurants} />}
      {state.selectedRestaurantId && <IngredientList
        restaurantId={state.selectedRestaurantId}
        permissions={session.permissionsFor(state.selectedRestaurantId)}
        sessionKey={session.sessionKey}
        getIngredients={session.listIngredients}
      />}
      {!state.busy && state.restaurants === null && <button onClick={session.retry}>Retry</button>}
      <button onClick={session.signOut}>Sign out</button>{state.busy && <p role="status">Loading restaurants</p>}
      {state.message && <p role="alert">{state.message}</p>}
    </section>}
  </main>;
}
