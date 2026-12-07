import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  failed: boolean
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card fatal">
        <h2>Что-то пошло не так</h2>
        <p className="sub">Незавершённые чеки сохранены на устройстве. Перезагрузите страницу.</p>
        <button className="btn" onClick={() => location.reload()}>
          Перезагрузить
        </button>
      </div>
    )
  }
}
