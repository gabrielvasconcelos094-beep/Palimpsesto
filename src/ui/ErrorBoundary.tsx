import { Component, type ErrorInfo, type ReactNode } from 'react';

/**
 * Rede de segurança contra "tela branca": um erro inesperado ao desenhar uma tela não derruba o
 * app inteiro. Os dados não são tocados (ficam como estavam); a pessoa pode tentar de novo ou voltar
 * ao início. É reiniciada a cada troca de tela (`resetKey`).
 */
interface Props {
  children: ReactNode;
  resetKey: string;
}
interface State {
  failed: boolean;
  /** A tela (rota) em que o estado foi calculado; ao mudar, o aviso some. */
  key: string | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, key: null };

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    if (state.key === props.resetKey) return null;
    return { key: props.resetKey, failed: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Erro ao desenhar a tela:', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page" role="alert" style={{ paddingTop: 64 }}>
        <h1 className="h1">Algo deu errado nesta tela</h1>
        <p className="muted">Seus registros estão guardados e não foram alterados. Você pode tentar de novo ou voltar ao início.</p>
        <div className="row wrap" style={{ gap: 8, marginTop: 16 }}>
          <button className="btn primary" onClick={() => this.setState({ failed: false })}>
            Tentar de novo
          </button>
          <button
            className="btn"
            onClick={() => {
              location.hash = '/';
              this.setState({ failed: false });
            }}
          >
            Ir para o início
          </button>
        </div>
      </div>
    );
  }
}
