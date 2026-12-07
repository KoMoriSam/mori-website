<template>
  <div>
    <label class="otp validator" :class="sizeClass">
      <span></span>
      <span></span>
      <span></span>
      <span></span>
      <span></span>
      <span></span>
      <input
        ref="inputEl"
        :value="modelValue"
        type="text"
        autocomplete="one-time-code"
        inputmode="numeric"
        maxlength="6"
        :pattern="OTP_INPUT_PATTERN"
        :aria-label="ariaLabel"
        :disabled="disabled"
        required
        @input="onInput"
      />
    </label>
    <p v-if="hint" class="validator-hint hidden">{{ hint }}</p>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref } from "vue";
import { OTP_INPUT_PATTERN, OTP_LENGTH } from "../../../../shared/auth-providers.js";

const props = defineProps({
  modelValue: { type: String, default: "" },
  disabled: Boolean,
  size: {
    type: String,
    default: "md",
    validator: (value) => ["xs", "sm", "md", "lg", "xl"].includes(value),
  },
  hint: { type: String, default: "" },
  ariaLabel: { type: String, default: "" },
  autofocus: Boolean,
});

const emit = defineEmits(["update:modelValue", "complete"]);
const inputEl = ref(null);

const sizeClass = computed(() => `otp-${props.size}`);

function onInput(event) {
  const digits = event.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH);
  if (event.target.value !== digits) {
    event.target.value = digits;
  }
  const previous = props.modelValue;
  emit("update:modelValue", digits);
  if (digits.length === OTP_LENGTH && previous.length < OTP_LENGTH) {
    emit("complete", digits);
  }
}

function focus() {
  inputEl.value?.focus();
}

onMounted(() => {
  if (props.autofocus) {
    void nextTick(() => inputEl.value?.focus());
  }
});

defineExpose({ focus });
</script>
