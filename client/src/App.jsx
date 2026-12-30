import { useEffect } from 'react';
import { Provider, useDispatch } from 'react-redux';
import { RouterProvider } from 'react-router-dom';
import { router } from './app/router.jsx';
import { store } from './app/store.js';
import { ErrorBoundary } from './components/common/ErrorBoundary.jsx';
import { fetchCurrentUser } from './features/auth/authSlice.js';

function AppInitializer() {
  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(fetchCurrentUser());
  }, [dispatch]);

  return <RouterProvider router={router} />;
}

export function App() {
  return (
    <ErrorBoundary>
      <Provider store={store}>
        <AppInitializer />
      </Provider>
    </ErrorBoundary>
  );
}

export default App;
