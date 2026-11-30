import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Alert, Snackbar } from "@mui/material";

type ToastState = { message: string; severity: "success" | "error" | "info" } | null;

const ToastContext = createContext<{
  show: (message: string, severity?: "success" | "error" | "info") => void;
}>({
  show: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

/** Lightweight toast host (MUI Snackbar) — plan: restrained, functional motion. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ToastState>(null);

  const show = useCallback(
    (message: string, severity: "success" | "error" | "info" = "success") => {
      setToast({ message, severity });
    },
    [],
  );

  const value = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Snackbar
        open={toast !== null}
        autoHideDuration={3500}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
      >
        <Alert
          severity={toast?.severity ?? "info"}
          variant="filled"
          onClose={() => setToast(null)}
          sx={{ width: "100%" }}
        >
          {toast?.message ?? ""}
        </Alert>
      </Snackbar>
    </ToastContext.Provider>
  );
}
