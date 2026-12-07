import { findAuthProvider } from "../../../../shared/auth-providers.js";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";

import { authFailureMessage } from "@/features/auth/utils/notice";

export function useAuthNotice() {
  const { t } = useLocale();
  const toast = useToast({ duration: 4500 });

  return ({ failure, linked }) => {
    if (typeof failure === "string") {
      toast.error(t(`auth.errors.${authFailureMessage(failure)}`));
    } else {
      const provider = findAuthProvider(linked);
      if (provider) toast.success(t("auth.providerLinked", {
        provider: t(`auth.providers.${provider.id}`),
      }));
    }
  };
}
