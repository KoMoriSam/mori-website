<template>
  <form
    v-if="options.length"
    class="filter gap-y-1.5"
    :role="multiple ? 'group' : 'radiogroup'"
    :aria-label="label"
    @submit.prevent
    @reset.prevent="handleReset"
  >
    <input
      class="btn btn-xs btn-circle btn-soft btn-error"
      type="reset"
      value="×"
      :aria-label="resetLabel"
    />
    <input
      v-for="option in options"
      :key="option.value"
      class="btn btn-xs"
      :class="isSelected(option.value) ? 'btn-primary' : 'btn-soft'"
      :type="multiple ? 'checkbox' : 'radio'"
      :name="groupName"
      :value="option.value"
      :aria-label="option.label"
      :checked="isSelected(option.value)"
      @change="handleChange(option.value, $event.target.checked)"
    />
  </form>
</template>

<script setup>
import { computed, useId } from "vue";

const props = defineProps({
  modelValue: {
    type: [String, Array],
    default: "",
  },
  options: {
    type: Array,
    default: () => [],
  },
  label: {
    type: String,
    required: true,
  },
  resetLabel: {
    type: String,
    default: "×",
  },
  multiple: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits(["update:modelValue", "reset"]);
const groupName = `catalog-filter-${useId()}`;

const selectedValues = computed(() =>
  Array.isArray(props.modelValue)
    ? props.modelValue
    : props.modelValue
      ? [props.modelValue]
      : [],
);

const isSelected = (value) => selectedValues.value.includes(value);

const handleChange = (value, checked) => {
  if (props.multiple) {
    const next = checked
      ? [...selectedValues.value.filter((item) => item !== value), value]
      : selectedValues.value.filter((item) => item !== value);
    emit("update:modelValue", next);
    return;
  }

  if (checked) {
    emit(
      "update:modelValue",
      Array.isArray(props.modelValue) ? [value] : value,
    );
  }
};

const handleReset = () => {
  emit("update:modelValue", Array.isArray(props.modelValue) ? [] : "");
  emit("reset");
};
</script>
