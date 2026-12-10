import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode; es?: boolean; onBack?: () => void }
interface State { error: Error | null }

/** Si una pantalla falla, se dice qué ha pasado en vez de dejarlo todo en blanco. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Pantalla caída:', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    // Al cambiar de pantalla se vuelve a intentar
    if (prev.children !== this.props.children && this.state.error) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const es = this.props.es;
    return (
      <section className="card pad stack">
        <h3>{es ? 'Esta pantalla no se ha podido abrir' : 'This screen could not be opened'}</h3>
        <p className="muted">
          {es
            ? 'El resto de la app sigue funcionando. Manda esta línea a Ida y lo arreglamos:'
            : 'The rest of the app still works. Send this line to TECASA and we will fix it:'}
        </p>
        <pre className="error-detail">{error.message}</pre>
        <div className="row-actions">
          <button className="btn" onClick={() => this.setState({ error: null })}>{es ? 'Reintentar' : 'Try again'}</button>
          {this.props.onBack && <button className="btn ghost" onClick={this.props.onBack}>{es ? 'Volver al inicio' : 'Back to home'}</button>}
        </div>
      </section>
    );
  }
}
