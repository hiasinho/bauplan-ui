class Estimate < ApplicationRecord
  include TypedDecimal

  Forbidden = Class.new(StandardError)
  Conflict = Class.new(StandardError)

  STATUSES = {"draft" => "Draft", "sent" => "Awaiting decision", "approved" => "Approved", "declined" => "Declined"}.freeze
  MAX_LINES = 40

  belongs_to :client
  belongs_to :clerk, class_name: "User"
  has_many :lines, -> { order(:position) }, inverse_of: :estimate, dependent: :destroy
  has_many :events, -> { order(:id) }
  has_many :worksheets
  accepts_nested_attributes_for :lines

  typed_decimal :tax_rate, places: 3, from: 0, to: 100
  validates :title, presence: {message: "needs a few words"}, length: {maximum: 140}
  validates :notes, length: {maximum: 2000}
  validates :valid_until, presence: {message: "needs a date"}, on: :review, if: -> { valid_until_before_type_cast.blank? }
  validate { errors.add(:valid_until, "is not a date we can read") if valid_until.nil? && valid_until_before_type_cast.present? }
  validate(on: :review) { errors.add(:lines, "need at least one priced item") if priced_lines.empty? }
  validate { errors.add(:lines, "are limited to #{MAX_LINES} on one estimate") if lines.size > MAX_LINES }

  before_create { self.number = (Estimate.maximum(:number) || 2040) + 1 }
  before_update { self.revision += 1 }

  STATUSES.each_key { |name| define_method(:"#{name}?") { status == name } }

  scope :search, ->(text) {
    term = "%#{sanitize_sql_like(text.to_s.strip.sub(/\Ae-(?=\d)/i, ""))}%"
    joins(:client).where("estimates.title LIKE :q ESCAPE '\\' OR clients.name LIKE :q ESCAPE '\\' OR CAST(estimates.number AS TEXT) LIKE :q ESCAPE '\\'", q: term)
  }

  def reference = "E-#{number}"
  def priced_lines = lines.reject(&:untouched?)

  # Totals always come from the lines, in whole cents. Unpriceable lines (while
  # someone is still typing) count as nothing.
  def tally
    self.subtotal_cents = priced_lines.select(&:valid?).sum(&:cents)
    rate = BigDecimal(tax_rate_before_type_cast.to_s, exception: false)
    self.tax_cents = rate&.between?(0, 100) ? (subtotal_cents * rate / 100).round(0, :half_up).to_i : 0
    self.total_cents = subtotal_cents + tax_cents
    self
  end

  # An approved estimate is what the client agreed to. Nothing may write to it.
  def readonly? = super || (persisted? && status_in_database == "approved")

  def editable_by?(user) = draft? && owned_by?(user)
  def recallable_by?(user) = (sent? || declined?) && owned_by?(user)
  def decidable_by?(user) = sent? && user.manager?
  def owned_by?(user) = user.clerk? && clerk_id == user.id

  # Replace the contents of a draft. Runs inside Worksheet#file!.
  def refill!(payload, context:)
    lines.destroy_all
    assign_attributes(payload)
    lines.each.with_index(1) { |line, position| line.position = position }
    tally
    save!(context:)
  end

  def decide!(outcome, by:, revision:, note: nil)
    raise Forbidden unless by.manager?
    raise Conflict unless %w[approved declined].include?(outcome)

    move!(outcome, action: outcome, by:, revision:, note:) { sent? }
  end

  def recall!(by:, revision:)
    raise Forbidden unless owned_by?(by)

    move!("draft", action: "recalled", by:, revision:) { sent? || declined? }
  end

  def move!(status, action:, by:, revision:, note: nil)
    with_lock do
      raise Conflict unless yield && self.revision.to_s == revision.to_s

      events.create!(action:, user: by, note: note.presence, total_cents:)
      update!(status:)
    end
  end
end
