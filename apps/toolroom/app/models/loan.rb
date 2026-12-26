# frozen_string_literal: true

# One tool lent to one member, open until it is returned.
#
# Availability is checked inside the save transaction on locked rows. SQLite
# begins that transaction as the only writer, so a checkout, repair, suspension
# or retirement elsewhere cannot slip in between the check and the write.
class Loan < ApplicationRecord
  belongs_to :tool
  belongs_to :member
  belongs_to :operator

  scope :open, -> { where(returned_on: nil) }
  scope :due_today, -> { open.where(due_on: Date.current) }
  scope :overdue, -> { open.where(due_on: ...Date.current) }

  # The fault reported at check-in. nil means no repair was requested.
  attr_accessor :issue

  validates :checked_out_on, :due_on, presence: true
  validates :checked_out_on, comparison: {less_than_or_equal_to: -> { Date.current }, message: "can't be in the future"},
    allow_nil: true
  validates :due_on, comparison: {greater_than_or_equal_to: :checked_out_on, message: "can't be before the checkout date"},
    allow_nil: true, if: :checked_out_on
  validates :returned_on, comparison: {greater_than_or_equal_to: :checked_out_on, message: "can't be before the checkout date"},
    allow_nil: true, if: :checked_out_on
  validates :issue, presence: true, unless: -> { issue.nil? }
  validate :tool_can_be_lent, if: -> { open? && (will_save_change_to_tool_id? || will_save_change_to_returned_on? || new_record?) }
  validate :member_can_borrow, if: -> { open? && (will_save_change_to_member_id? || will_save_change_to_returned_on? || new_record?) }

  def open? = returned_on.nil?

  def overdue? = open? && due_on.present? && due_on < Date.current

  # The partial unique index is the last word on double loans.
  def save(...)
    super
  rescue ActiveRecord::RecordNotUnique
    errors.add(:tool, "is already on loan")
    false
  end

  # Closes the loan and, when an issue is given, opens a repair with it. Either
  # both are written or neither is. After a failure the note and issue stay on
  # the record for the form, and the loan still reads as open.
  def check_in(note:, operator:, issue: nil)
    errors.clear
    closed = false

    transaction(requires_new: true) do
      reload(lock: true) # also drops values left by a rejected attempt
      already_returned = !open?
      self.return_note = note
      self.issue = issue
      if already_returned
        errors.add(:base, "This loan has already been returned")
        next
      end

      self.returned_on = Date.current
      closed = save && open_repair(operator)
      raise ActiveRecord::Rollback unless closed
    end

    self.returned_on = returned_on_in_database unless closed
    closed
  end

  private

  def open_repair(operator)
    return true if issue.nil?

    repair = Repair.new(tool_id: tool_id, operator: operator, issue: issue, opened_on: Date.current)
    return true if repair.save

    repair.errors.each do |error|
      error.attribute == :issue ? errors.add(:issue, error.message) : errors.add(:base, error.full_message)
    end
    false
  end

  def tool_can_be_lent
    current = Tool.lock.find_by(id: tool_id) or return

    self.class.uncached do
      if current.retired?
        errors.add(:tool, "is retired")
      elsif Loan.open.where.not(id: id).exists?(tool_id: tool_id)
        errors.add(:tool, "is already on loan")
      elsif Repair.open.exists?(tool_id: tool_id)
        errors.add(:tool, "is in repair")
      end
    end
  end

  def member_can_borrow
    errors.add(:member, "is suspended") if Member.lock.find_by(id: member_id)&.suspended?
  end
end
