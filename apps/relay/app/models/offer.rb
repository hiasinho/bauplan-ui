class Offer < ApplicationRecord
  belongs_to :shift
  belongs_to :offered_by, class_name: "Staffer"
  belongs_to :claimed_by, class_name: "Staffer", optional: true

  validates :note, presence: { message: "is needed so the next host knows what to do." },
    length: { maximum: 500, message: "must be 500 characters or fewer." }

  scope :open, -> { where(status: "open") }

  def open?
    status == "open"
  end
end
