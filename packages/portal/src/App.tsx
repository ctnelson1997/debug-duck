import { Navigate, Route, Routes } from 'react-router-dom';
import { AssignmentDetail } from './routes/AssignmentDetail';
import { Billing } from './routes/Billing';
import { ClassDetail } from './routes/ClassDetail';
import { ConversationView } from './routes/ConversationView';
import { Dashboard } from './routes/Dashboard';
import { MagicLinkLanding } from './routes/MagicLinkLanding';
import { SignIn } from './routes/SignIn';
import { StudentDetail } from './routes/StudentDetail';
import { useCurrentTeacher } from './hooks/useCurrentTeacher';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { data: teacher, isLoading } = useCurrentTeacher();
  if (isLoading) return null;
  if (!teacher) return <Navigate to="/sign-in" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      <Route path="/auth/redeem" element={<MagicLinkLanding />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path="/classes/:id"
        element={
          <ProtectedRoute>
            <ClassDetail />
          </ProtectedRoute>
        }
      />
      <Route
        path="/classes/:id/students/:studentId"
        element={
          <ProtectedRoute>
            <StudentDetail />
          </ProtectedRoute>
        }
      />
      <Route
        path="/classes/:id/conversations/:conversationId"
        element={
          <ProtectedRoute>
            <ConversationView />
          </ProtectedRoute>
        }
      />
      <Route
        path="/classes/:id/assignments/:assignmentId"
        element={
          <ProtectedRoute>
            <AssignmentDetail />
          </ProtectedRoute>
        }
      />
      <Route
        path="/billing"
        element={
          <ProtectedRoute>
            <Billing />
          </ProtectedRoute>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
