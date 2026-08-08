import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';

import MobileApp from '@/mobile/MobileApp';
import WebApp from '@/web/WebApp';
import WorkspaceChooser from '@/shared/WorkspaceChooser';
import { I18nProvider } from '@/i18n/I18nProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';



// file:// (Electron desktop build) has no history server — use hash routing there.
const Router =
  typeof window !== 'undefined' && window.location.protocol === 'file:' ? HashRouter : BrowserRouter;

export default function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <Router>
          <Routes>
            <Route path="/" element={<WorkspaceChooser />} />
            <Route path="/mobile/*" element={<MobileApp />} />
            <Route path="/web/*" element={<WebApp />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Router>
      </I18nProvider>
    </ThemeProvider>
  );
}

