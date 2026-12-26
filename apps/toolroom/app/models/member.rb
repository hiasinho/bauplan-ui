# frozen_string_literal: true

# Someone who borrows tools from the library.
class Member < ApplicationRecord
  has_many :loans, dependent: :restrict_with_error

  scope :active, -> { where(suspended: false) }

  normalizes :name, with: ->(name) { name.strip }
  normalizes :email, with: ->(email) { email.strip.downcase }

  validates :name, :email, presence: true
  validates :email, format: {with: URI::MailTo::EMAIL_REGEXP}, uniqueness: {case_sensitive: false}, allow_blank: true
  validate :no_open_loans, if: -> { suspended? && will_save_change_to_suspended? }, on: :update

  private

  # Runs inside the save transaction. Skips the request's query cache, which
  # may predate another operator's checkout.
  def no_open_loans
    return unless Loan.uncached { Loan.open.exists?(member_id: id) }

    errors.add(:suspended, "can't be set while this member has a tool on loan")
  end
end
