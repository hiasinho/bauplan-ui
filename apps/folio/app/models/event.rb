# One entry in an estimate's history. Written once, never changed.
class Event < ApplicationRecord
  belongs_to :estimate
  belongs_to :user

  validates :action, inclusion: {in: %w[created saved sent recalled approved declined]}
  validates :note, length: {maximum: 1000}
  validates :note, presence: {message: "is needed so the clerk knows what to change"}, if: -> { action == "declined" }

  def readonly? = persisted?
end
