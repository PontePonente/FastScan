import React from "react";
import { StudioEditor } from "@/components/StudioEditor";
import { Header } from "@/components/Header";
import { LoginGate } from "@/components/LoginGate";
import { AuthProvider } from "@/context/AuthContext";

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <LoginGate>
        <div>
          <Header />
          <div className="bg-gray-100 min-h-screen flex flex-col pt-6 pb-10 items-center px-3 sm:px-6">
            <div className="w-full max-w-6xl">
              <StudioEditor />
            </div>
          </div>
        </div>
      </LoginGate>
    </AuthProvider>
  );
};

export default App;
