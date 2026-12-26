# frozen_string_literal: true

# One physical tool, identified by the code on its label.
class Tool < ApplicationRecord
  has_many :loans, dependent: :restrict_with_error
  has_many :repairs, dependent: :restrict_with_error
  # Lists can preload these: Tool.includes(:current_repair, current_loan: :member)
  has_one :current_loan, -> { where(returned_on: nil) }, class_name: "Loan"
  has_one :current_repair, -> { where(completed_on: nil) }, class_name: "Repair"

  scope :available, -> {
    where(retired: false)
      .where.not(id: Loan.open.select(:tool_id))
      .where.not(id: Repair.open.select(:tool_id))
  }
  # Blank means no filter; an unknown status matches nothing.
  scope :with_status, ->(status) {
    case status.to_s
    when "" then all
    when "available" then available
    when "on_loan" then where(id: Loan.open.select(:tool_id))
    when "in_repair" then where(id: Repair.open.select(:tool_id))
    when "retired" then where(retired: true)
    else none
    end
  }

  normalizes :code, :name, :category, with: ->(value) { value.strip }

  validates :code, :name, :category, presence: true
  validates :code, uniqueness: {case_sensitive: false}, allow_blank: true
  validate :not_in_use, if: -> { retired? && will_save_change_to_retired? }, on: :update

  def status
    if retired? then "retired"
    elsif current_loan then "on_loan"
    elsif current_repair then "in_repair"
    else "available"
    end
  end

  private

  # Runs inside the save transaction. Skips the request's query cache, which
  # may predate another operator's checkout or repair.
  def not_in_use
    self.class.uncached do
      if Loan.open.exists?(tool_id: id)
        errors.add(:retired, "can't be set while this tool is on loan")
      elsif Repair.open.exists?(tool_id: id)
        errors.add(:retired, "can't be set while this tool is in repair")
      end
    end
  end
end
