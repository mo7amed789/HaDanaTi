import React from 'react';

interface State { hasError: boolean; }

export class AppErrorBoundary extends React.Component<React.PropsWithChildren, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: unknown) {
    console.error('UI rendering error', error);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <main className="min-h-screen bg-stone-50 flex items-center justify-center p-6" dir="rtl">
        <section className="panel max-w-lg text-center" role="alert" aria-labelledby="app-error-title">
          <h1 id="app-error-title" className="text-xl font-extrabold text-neutral-900">تعذر عرض هذه الصفحة</h1>
          <p className="mt-2 text-sm text-neutral-600">حدث خطأ غير متوقع. أعد تحميل الصفحة، وإذا استمر الخطأ تواصل مع إدارة المنصة.</p>
          <button type="button" className="primary-button mt-5" onClick={() => window.location.reload()}>إعادة تحميل الصفحة</button>
        </section>
      </main>
    );
  }
}
