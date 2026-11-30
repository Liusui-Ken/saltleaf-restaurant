import { Admin } from './admin/Admin.tsx';
import { useRoute } from './util.ts';
import { Book } from './site/Book.tsx';
import { Home } from './site/Home.tsx';
import { Manage } from './site/Manage.tsx';

export default function App() {
  const route = useRoute();
  // Remount pages on route change so each starts from its own URL parameters.
  const key = route.path + '?' + route.query.toString();
  switch (route.path) {
    case '/book':
      return <Book key={key} route={route} />;
    case '/manage':
      return <Manage key={key} route={route} />;
    case '/admin':
      return <Admin />;
    default:
      return <Home />;
  }
}
