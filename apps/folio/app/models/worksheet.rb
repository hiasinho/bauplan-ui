# A clerk's work in progress on a new or existing draft. It keeps exactly what
# was typed, so leaving for the review page, reloading or a failed save loses
# nothing. Nobody else sees the changes until the worksheet is filed.
class Worksheet < ApplicationRecord
  Closed = Class.new(StandardError) # already filed or discarded
  Moved = Class.new(StandardError)  # written by another tab since this version was read
  FIELDS = %w[client_id title valid_until tax_rate notes].freeze
  LINE_FIELDS = %w[description quantity unit_price].freeze
  BLANK_LINE = LINE_FIELDS.index_with("").freeze
  STARTER = {"client_id" => "", "title" => "", "valid_until" => "", "tax_rate" => "8.25", "notes" => "",
             "lines_attributes" => [BLANK_LINE, BLANK_LINE]}.freeze

  belongs_to :user
  belongs_to :estimate, optional: true

  validate { errors.add(:payload, "is too large") if payload.to_json.bytesize > 100_000 }

  scope :in_progress, -> { where(closed_at: nil) }

  def self.start(user, estimate = nil)
    raise Estimate::Forbidden unless user.clerk?

    if estimate
      raise Estimate::Forbidden unless estimate.owned_by?(user)

      existing = user.worksheets.in_progress.find_by(estimate:)
      return existing if existing
      raise Estimate::Conflict unless estimate.draft?

      user.worksheets.create!(estimate:, base_revision: estimate.revision, payload: snapshot(estimate))
    else
      user.worksheets.in_progress.where(estimate: nil).find { _1.payload == STARTER } ||
        user.worksheets.create!(payload: STARTER)
    end
  end

  def self.snapshot(estimate)
    plain = ->(value) { value.is_a?(BigDecimal) ? value.to_s("F").delete_suffix(".0") : value.to_s }
    FIELDS.index_with { plain.(estimate[_1]) }.merge(
      "lines_attributes" => estimate.lines.map { |line| LINE_FIELDS.index_with { plain.(line[_1]) } }
    )
  end

  # Every write names the edition it was based on. It is checked and moved on
  # under one lock, so of two tabs holding the same edition only one can write.
  # The block may add or remove rows as part of the same write.
  def keep!(fields, edition:)
    with_lock do
      kept = payload.merge(self.class.clean(fields))
      kept["lines_attributes"] = yield(kept["lines_attributes"]).first(Estimate::MAX_LINES) if block_given?
      # The same text arriving again (its first answer got lost) is not a conflict.
      next if edition.present? && kept == payload && !closed_at

      expect!(edition)
      update!(payload: kept, edition: self.edition + 1)
    end
  end

  def discard!(edition:)
    with_lock do
      expect!(edition)
      update!(closed_at: Time.current)
    end
  end

  def expect!(seen)
    raise Closed if closed_at
    raise Moved unless seen.to_s == edition.to_s
  end

  def self.clean(fields)
    rows = fields.fetch("lines_attributes", [])
    rows = rows.sort_by { |index, _| index.to_i }.map(&:last) if rows.is_a?(Hash)
    fields.slice(*FIELDS).merge("lines_attributes" => rows.map { BLANK_LINE.merge(_1.slice(*LINE_FIELDS)) })
  end

  def rows = payload.fetch("lines_attributes")

  # What the worksheet would become. Never saved.
  def preview
    Estimate.new(payload.merge("clerk" => user)) { _1.number = estimate&.number }.tally
  end

  def outdated?
    estimate_id? && !(estimate.draft? && estimate.revision == base_revision)
  end

  # Save the worksheet as its estimate, and optionally send it for a decision.
  # `edition` is the version the clerk was looking at; nothing else is filed.
  def file!(send_it:, edition:)
    with_lock do
      expect!(edition)
      raise Estimate::Forbidden unless user.clerk?

      record = estimate_id ? Estimate.lock.find(estimate_id) : Estimate.new(clerk: user)
      raise Estimate::Forbidden unless record.owned_by?(user)
      raise Estimate::Conflict unless record.new_record? || (record.draft? && record.revision == base_revision)

      action = record.new_record? ? "created" : "saved"
      filled = payload.merge("lines_attributes" => rows.reject { |row| row.values.all?(&:blank?) })
      record.refill!(filled, context: send_it ? :review : :draft)
      record.events.create!(action:, user:, total_cents: record.total_cents)
      record.move!("sent", action: "sent", by: user, revision: record.revision) { record.draft? } if send_it
      update!(estimate: record, closed_at: Time.current)
      record
    end
  end

  def heading = estimate ? estimate.reference : "New estimate"
end
