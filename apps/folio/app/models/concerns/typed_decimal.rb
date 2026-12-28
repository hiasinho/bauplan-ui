# Decimals as people type them. "1,250" and "$0.085" are understood; "0,085" is
# rejected rather than read as 85, and extra decimals are never rounded away.
module TypedDecimal
  extend ActiveSupport::Concern

  class_methods do
    def typed_decimal(name, places:, **range)
      define_method(:"#{name}=") do |value|
        value = value.strip.delete_prefix("$") if value.is_a?(String)
        value = value.delete(",") if value.is_a?(String) && value.match?(/\A[1-9]\d{0,2}(,\d{3})+(\.\d+)?\z/)
        super(value)
      end

      validates name, numericality: {message: "must be a number, like 1250 or 0.085"}, unless: :untouched?
      validate unless: :untouched? do
        exact = BigDecimal(public_send(:"#{name}_before_type_cast").to_s, exception: false)
        next unless exact&.finite?

        errors.add(name, "can have at most #{places} decimal places") if exact != exact.round(places)
        errors.add(name, "must be more than #{range[:above]}") if range[:above] && exact <= range[:above]
        errors.add(name, "must be #{range[:from]} or more") if range[:from] && exact < range[:from]
        errors.add(name, "must be #{range[:to].to_fs(:delimited)} or less") if exact > range[:to]
      end
    end
  end

  def untouched? = false
end
