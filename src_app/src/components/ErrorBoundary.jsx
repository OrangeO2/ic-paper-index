import React from 'react'

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || String(error) }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="ex-error-box" role="alert">
          <div className="ex-error-title">{this.props.label || '组件渲染异常'}</div>
          <div className="ex-error-msg">{this.state.message}</div>
        </div>
      )
    }
    return this.props.children
  }
}
