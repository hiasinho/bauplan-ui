class Line < ApplicationRecord
  include TypedDecimal

  belongs_to :estimate, inverse_of: :lines

  typed_decimal :quantity, places: 2, above: 0, to: 1_000_000
  typed_decimal :unit_price, places: 4, from: 0, to: 100_000
  validates :description, presence: {message: "needs a description"}, length: {maximum: 500}, unless: :untouched?

  before_save { self.amount_cents = cents }

  # Rounded half up to the cent, once per line, so the column adds up on paper.
  def cents = (quantity * unit_price * 100).round(0, :half_up).to_i

  # A row nobody has typed in. It is ignored rather than reported as an error.
  def untouched?
    description.blank? && quantity_before_type_cast.blank? && unit_price_before_type_cast.blank?
  end

  def readonly? = super || (persisted? && estimate.readonly?)
end
