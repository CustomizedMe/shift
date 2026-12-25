// @vitest-environment jsdom
/** The app starts, and a new player can get from the welcome screen to a plan for today. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { fresh, getState, setState } from '../src/state/store';

beforeEach(() => {
  window.scrollTo = () => {};
  localStorage.clear();
  setState(fresh());
});
afterEach(cleanup);

describe('the app', () => {
  it('welcomes a new player', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  });

  it('shows a plan to a player who knows some chords', () => {
    const s = fresh();
    s.known = ['Em', 'Am', 'D', 'G', 'C'];
    s.onboarded = true;
    setState(s);
    render(<App />);
    expect(screen.getByText(/Start session/)).toBeTruthy();
    for (const tab of ['Songs', 'Chords', 'Progress', 'Today']) {
      fireEvent.click(screen.getByRole('button', { name: tab }));
    }
    expect(getState().known).toHaveLength(5);
  });
});
