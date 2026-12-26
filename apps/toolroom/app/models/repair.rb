# frozen_string_literal: true

# A fault that keeps a tool off the shelf until it is resolved.
class Repair < ApplicationRecord
  belongs_to :tool
  belongs_to :operator

  scope :open, -> { where(completed_on: nil) }

  validates :issue, :opened_on, presence: true
  validates :opened_on, comparison: {less_than_or_equal_to: -> { Date.current }, message: "can't be in the future"},
    allow_nil: true
  validates :completed_on, comparison: {greater_than_or_equal_to: :opened_on, message: "can't be before the repair was opened"},
    allow_nil: true, if: :opened_on
  validates :resolution, presence: true, unless: :open?
  validate :tool_can_be_repaired, if: -> { open? && (will_save_change_to_tool_id? || will_save_change_to_completed_on? || new_record?) }

  def open? = completed_on.nil?

  # The partial unique index is the last word on double repairs.
  def save(...)
    super
  rescue ActiveRecord::RecordNotUnique
    errors.add(:tool, "is already in repair")
    false
  end

  # Returns the tool to the shelf. After a failure the resolution stays on the
  # record for the form, and the repair still reads as open.
  def complete(resolution:)
    errors.clear
    completed = false

    transaction(requires_new: true) do
      reload(lock: true) # also drops values left by a rejected attempt
      already_completed = !open?
      self.resolution = resolution
      if already_completed
        errors.add(:base, "This repair has already been completed")
        next
      end

      self.completed_on = Date.current
      completed = save
    end

    self.completed_on = completed_on_in_database unless completed
    completed
  end

  private

  # Same locking as Loan#tool_can_be_lent, so the two cannot cross.
  def tool_can_be_repaired
    current = Tool.lock.find_by(id: tool_id) or return

    self.class.uncached do
      if current.retired?
        errors.add(:tool, "is retired")
      elsif Loan.open.exists?(tool_id: tool_id)
        errors.add(:tool, "is on loan")
      elsif Repair.open.where.not(id: id).exists?(tool_id: tool_id)
        errors.add(:tool, "is already in repair")
      end
    end
  end
end
