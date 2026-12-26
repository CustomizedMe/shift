/** If a screen throws, say so and offer a way back, instead of leaving a blank page. */
import { Component, type ReactNode } from 'react';

export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="app" style={{ paddingTop: 80 }}>
        <h1 className="lede">Something went wrong on this screen</h1>
        <p className="muted">
          Your progress is safe: it is saved on this device. Reload to carry on. If it keeps happening, please
          report it on the project page.
        </p>
        <button className="btn solid wide" style={{ marginTop: 20 }} onClick={() => location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
